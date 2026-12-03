// アップロード（FN0301-BR29）

use super::*;

// アップロード（FN0301-BR29）。上限はサーバーの設定（既定 1 GB、10 GB まで。FN0902）。
// メモリに読まず、データのフォルダの tmp/upload/ へ少しずつ書いてから、すべて届いたら置き場所へ移す
// （途中で切れても元のファイルを壊さない）
pub async fn upload_node(
    State(state): State<AppState>,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> Result<StatusCode, ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    let max_mb = crate::service::server_settings::get(&conn).upload_max_mb;
    let max_bytes = max_mb as u64 * 1024 * 1024;
    let too_large = || {
        ApiError::new(
            StatusCode::PAYLOAD_TOO_LARGE,
            format!(
                "1 回にアップロードできるのは合計 {} までです（サーバーの設定）",
                format_mb(max_mb)
            ),
        )
    };
    // 送る前に分かる大きさで先に断る（multipart の区切りの分だけ少し大きい）
    if headers
        .get(axum::http::header::CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok())
        .is_some_and(|length| length > max_bytes + 1024 * 1024)
    {
        return Err(too_large());
    }

    let temp_dir = state.config.data_dir().join("tmp").join("upload");
    let Received {
        parent_path,
        uploads,
        paths,
    } = receive(&mut multipart, &temp_dir, max_bytes, too_large).await?;
    if uploads.0.len() != paths.len() {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "アップロードの内容が正しくありません",
        ));
    }

    // 書き込む前に、すべての書き込み先がノードのルートの中かを確かめる
    let mut targets = Vec::new();
    let mut relatives = Vec::new();
    for (temp, relative_path) in uploads.0.iter().zip(&paths) {
        let relative = join_path(&parent_path, relative_path.trim_matches('/'));
        let file_path =
            node::resolve(&state.config.folder_root, &relative).map_err(to_api_error)?;
        targets.push((temp.clone(), file_path));
        relatives.push(relative);
    }

    // ほかの人がロックしているファイルは上書きしない（FN0301-BR38）
    node_lock::ensure_unlocked(&conn, &user.user_id, &relatives).map_err(to_api_error)?;

    let mut overwritten = 0;
    for ((temp, file_path), relative) in targets.into_iter().zip(&relatives) {
        // 上書きする前の中身を以前の版として残す（FN0301-BR39）
        if file_path.is_file() {
            overwritten += 1;
            node_version::keep_before_overwrite(
                &conn,
                &state.config,
                &user.user_id,
                relative,
                &file_path,
            );
        }
        move_into_place(&temp, &file_path).await?;
    }

    let detail = audit_detail(&paths, overwritten);
    let parent = parent_path.trim_matches('/').to_string();
    audit::record(
        &conn,
        &state.config.mode,
        &user,
        audit::FILE_UPLOAD,
        audit::Change {
            target: &parent,
            target_name: parent.rsplit('/').next().unwrap_or_default(),
            detail: &detail,
            ..Default::default()
        },
    );
    // 入れたフォルダ（中のフォルダへ入れたときも）にも記録する
    relatives.push(parent);
    node::record_updates(&conn, &state.config.folder_root, &user.user_id, &relatives);
    Ok(StatusCode::OK)
}

// 届いたもの。ファイルは tmp/upload/ の書きかけ（paths と同じ順）
struct Received {
    parent_path: String,
    uploads: TempFiles,
    paths: Vec<String>,
}

// multipart を読み、ファイルは少しずつ temp_dir に書く。合計が max_bytes を超えたら too_large で断る
async fn receive(
    multipart: &mut Multipart,
    temp_dir: &std::path::Path,
    max_bytes: u64,
    too_large: impl Fn() -> ApiError,
) -> Result<Received, ApiError> {
    tokio::fs::create_dir_all(temp_dir)
        .await
        .map_err(to_api_error)?;
    let mut uploads = TempFiles(Vec::new());
    let mut parent_path = None;
    let mut paths = Vec::new();
    let mut total: u64 = 0;

    while let Some(mut field) = multipart
        .next_field()
        .await
        .map_err(|_| StatusCode::BAD_REQUEST)?
    {
        match field.name() {
            Some("parentPath") => {
                parent_path = Some(field.text().await.map_err(|_| StatusCode::BAD_REQUEST)?);
            }
            Some("files") => {
                if field.file_name().is_none() {
                    return Err(StatusCode::BAD_REQUEST.into());
                }
                let temp = temp_dir.join(uuid::Uuid::new_v4().simple().to_string());
                uploads.0.push(temp.clone());
                let mut file = tokio::fs::File::create(&temp).await.map_err(to_api_error)?;
                while let Some(chunk) = field.chunk().await.map_err(|_| StatusCode::BAD_REQUEST)? {
                    total += chunk.len() as u64;
                    if total > max_bytes {
                        return Err(too_large());
                    }
                    file.write_all(&chunk).await.map_err(to_api_error)?;
                }
                file.flush().await.map_err(to_api_error)?;
            }
            Some("paths") => {
                paths.push(field.text().await.map_err(|_| StatusCode::BAD_REQUEST)?);
            }
            _ => {}
        }
    }

    Ok(Received {
        parent_path: parent_path.ok_or(StatusCode::BAD_REQUEST)?,
        uploads,
        paths,
    })
}

// 書きかけを置き場所へ移す
async fn move_into_place(
    temp: &std::path::Path,
    file_path: &std::path::Path,
) -> Result<(), ApiError> {
    if let Some(parent) = file_path.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(to_api_error)?;
    }
    // 別のドライブなら移せないので、写してから消す（元は TempFiles が消す）
    if tokio::fs::rename(temp, file_path).await.is_err() {
        tokio::fs::copy(temp, file_path)
            .await
            .map_err(to_api_error)?;
    }
    Ok(())
}

// 変更の記録の中身。記録は 1 回のアップロードで 1 つ（フォルダごと入れると数が多いため。名前は先頭の 5 つまで）
fn audit_detail(paths: &[String], overwritten: usize) -> String {
    let names: Vec<&str> = paths
        .iter()
        .take(5)
        .map(|path| path.trim_matches('/'))
        .collect();
    let overwritten = if overwritten > 0 {
        format!("（うち上書き {overwritten} 件）")
    } else {
        String::new()
    };
    let more = if paths.len() > names.len() {
        " ほか"
    } else {
        ""
    };
    format!(
        "{} 件{overwritten}: {}{more}",
        paths.len(),
        names.join("、")
    )
}

// 途中の書きかけ（と、別のドライブへ写した元）を消す
struct TempFiles(Vec<std::path::PathBuf>);

impl Drop for TempFiles {
    fn drop(&mut self) {
        for path in &self.0 {
            let _ = std::fs::remove_file(path);
        }
    }
}

fn format_mb(mb: i64) -> String {
    if mb >= 1024 && mb % 1024 == 0 {
        format!("{} GB", mb / 1024)
    } else {
        format!("{mb} MB")
    }
}
