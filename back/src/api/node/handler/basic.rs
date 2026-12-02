// 一覧・作成・削除・開く・名前の変更・説明・移動・コピー（FN0301）

use super::*;

// ノード一覧を取得
pub async fn get_nodes(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<NodeQuery>,
) -> Result<Json<NodeResponse>, ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;

    // ノードのルートの外は読ませない。消えたフォルダは 404
    let dir = node::resolve(&state.config.folder_root, &query.path).map_err(to_api_error)?;
    if !dir.is_dir() {
        return Err(ApiError::new(
            StatusCode::NOT_FOUND,
            "フォルダが見つかりません",
        ));
    }

    let response = node::get_nodes(&conn, &state.config.folder_root, &user.user_id, &query.path)
        .map_err(to_api_error)?;

    Ok(Json(response))
}

// ノードの作成
pub async fn create_node(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<CreateNodeRequest>,
) -> Result<StatusCode, ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    node::create_node(
        &state.config.folder_root,
        &request.parent_path,
        &request.node_type,
        &request.name,
    )
    .map_err(to_api_error)?;
    let path = join_path(&request.parent_path, &request.name);
    node::record_updates(
        &conn,
        &state.config.folder_root,
        &user.user_id,
        std::slice::from_ref(&path),
    );
    audit::record(
        &conn,
        &state.config.mode,
        &user,
        audit::FILE_CREATE,
        audit::Change {
            target: &path,
            target_name: &request.name,
            detail: kind_label(&request.node_type),
            ..Default::default()
        },
    );
    Ok(StatusCode::CREATED)
}

// ノードの削除
pub async fn delete_node(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<CreateNodeRequest>,
) -> Result<Json<DeleteNodeResponse>, ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    // ほかの人がロックしているもの（フォルダなら中のもの）は消せない（FN0301-BR38）
    node_lock::ensure_unlocked(
        &conn,
        &user.user_id,
        &[join_path(&request.parent_path, &request.name)],
    )
    .map_err(to_api_error)?;
    // すぐに消さず、ゴミ箱へ移す（FN0302-BR01）。ゴミ箱が別のドライブにあると写すので、別のスレッドで行う
    let config = state.config.clone();
    let (parent_path, node_type, name, user_id) = (
        request.parent_path.clone(),
        request.node_type.clone(),
        request.name.clone(),
        user.user_id.clone(),
    );
    let (conn, moved) = tokio::task::spawn_blocking(move || {
        let moved = trash::move_to_trash(&conn, &config, &parent_path, &node_type, &name, &user_id);
        (conn, moved)
    })
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let trash_id = moved.map_err(to_api_error)?;
    // 消したものの入っていたフォルダに、消した人を記録する（FN0301-BR34）
    let path = join_path(&request.parent_path, &request.name);
    node::record_updates(
        &conn,
        &state.config.folder_root,
        &user.user_id,
        std::slice::from_ref(&path),
    );
    audit::record(
        &conn,
        &state.config.mode,
        &user,
        audit::FILE_DELETE,
        audit::Change {
            target: &path,
            target_name: &request.name,
            detail: kind_label(&request.node_type),
            ..Default::default()
        },
    );
    Ok(Json(DeleteNodeResponse { trash_id }))
}

// 削除の結果。ゴミ箱の ID（画面の「元に戻す」で使う。FN0301-BR46）
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteNodeResponse {
    pub trash_id: String,
}

// ファイルを開く
pub async fn open_node(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<OpenNodeRequest>,
) -> Result<StatusCode, ApiError> {
    require_login(&state, &headers)?;
    if state.config.mode.is_local() {
        let file_path =
            node::resolve(&state.config.folder_root, &request.path).map_err(to_api_error)?;
        if !file_path.exists() {
            return Err(ApiError::new(
                StatusCode::NOT_FOUND,
                "ファイルが見つかりません",
            ));
        }

        open::that(file_path).map_err(|e| {
            crate::elog!("open_node error: {:?}", e);
            ApiError::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "ファイルを開けませんでした",
            )
        })?;
    } else {
        // サーバー上のファイルは利用者の PC の OS では開けない
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "共有サーバーのファイルはアプリから開けません",
        ));
    }
    Ok(StatusCode::OK)
}

// 名前の変更（FN0301-BR18）
pub async fn rename_node(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<RenameNodeRequest>,
) -> Result<StatusCode, ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    node_lock::ensure_unlocked(
        &conn,
        &user.user_id,
        &[join_path(&request.parent_path, &request.name)],
    )
    .map_err(to_api_error)?;
    node::rename_node(
        &conn,
        &state.config.folder_root,
        &request.parent_path,
        &request.name,
        request.new_name.trim(),
    )
    .map_err(to_api_error)?;
    let path = join_path(&request.parent_path, request.new_name.trim());
    node::record_updates(
        &conn,
        &state.config.folder_root,
        &user.user_id,
        std::slice::from_ref(&path),
    );
    let source = join_path(&request.parent_path, &request.name);
    let detail = format!("「{}」から", request.name);
    audit::record(
        &conn,
        &state.config.mode,
        &user,
        audit::FILE_RENAME,
        audit::Change {
            target: &path,
            target_name: request.new_name.trim(),
            source: &source,
            detail: &detail,
        },
    );
    Ok(StatusCode::NO_CONTENT)
}

// ファイル・フォルダの説明を書く（FN0301-BR33）。だれでも書ける
pub async fn update_description(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<NodeDescriptionRequest>,
) -> Result<StatusCode, ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    node::update_description(
        &conn,
        &state.config.folder_root,
        &request.path,
        &request.description,
    )
    .map_err(to_api_error)?;
    // 説明は全員で使うものなので、変更の記録に残す（FN0905-BR02）
    let path = request.path.trim_matches('/');
    let detail = if request.description.trim().is_empty() {
        "説明を消した".to_string()
    } else {
        format!("「{}」", request.description.trim())
    };
    audit::record(
        &conn,
        &state.config.mode,
        &user,
        audit::FILE_DESCRIBE,
        audit::Change {
            target: path,
            target_name: path.rsplit('/').next().unwrap_or_default(),
            detail: &detail,
            ..Default::default()
        },
    );
    Ok(StatusCode::NO_CONTENT)
}

// 移動（FN0301-BR19）
pub async fn move_nodes(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<TransferNodesRequest>,
) -> Result<StatusCode, ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    node_lock::ensure_unlocked(&conn, &user.user_id, &request.paths).map_err(to_api_error)?;
    node::move_nodes(
        &conn,
        &state.config.folder_root,
        &request.paths,
        &request.dest_path,
    )
    .map_err(to_api_error)?;
    // 移したもの・移した先・元のフォルダに記録する（元のパスはもう無いので、その親だけが記録される）
    let mut changed = request.paths.clone();
    for path in &request.paths {
        let name = path
            .trim_matches('/')
            .rsplit('/')
            .next()
            .unwrap_or_default();
        let moved = join_path(&request.dest_path, name);
        let source = path.trim_matches('/');
        let detail = format!("folder/{source} から");
        audit::record(
            &conn,
            &state.config.mode,
            &user,
            audit::FILE_MOVE,
            audit::Change {
                target: &moved,
                target_name: name,
                source,
                detail: &detail,
            },
        );
        changed.push(moved);
    }
    node::record_updates(&conn, &state.config.folder_root, &user.user_id, &changed);
    Ok(StatusCode::NO_CONTENT)
}

// コピー（FN0301-BR20）
pub async fn copy_nodes(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<TransferNodesRequest>,
) -> Result<Json<CopyNodesResponse>, ApiError> {
    let conn = connection::connect();
    let user = auth::get_login_user(&conn, &state, &headers).ok_or(StatusCode::UNAUTHORIZED)?;
    // 大きなフォルダは写すのに時間がかかるので、別のスレッドで行う（ほかの要求を待たせない）
    let (folder_root, paths, dest_path) = (
        state.config.folder_root.clone(),
        request.paths.clone(),
        request.dest_path.clone(),
    );
    let names =
        tokio::task::spawn_blocking(move || node::copy_nodes(&folder_root, &paths, &dest_path))
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
            .map_err(to_api_error)?;
    let copied: Vec<String> = names
        .iter()
        .map(|name| join_path(&request.dest_path, name))
        .collect();
    for ((path, name), source) in copied.iter().zip(&names).zip(&request.paths) {
        let source = source.trim_matches('/');
        let detail = format!("folder/{source} から");
        audit::record(
            &conn,
            &state.config.mode,
            &user,
            audit::FILE_COPY,
            audit::Change {
                target: path,
                target_name: name,
                detail: &detail,
                ..Default::default()
            },
        );
    }
    node::record_updates(&conn, &state.config.folder_root, &user.user_id, &copied);
    Ok(Json(CopyNodesResponse { names }))
}
