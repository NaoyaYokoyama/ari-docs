// 自分の PC のバックエンドの待ち受けポートを決める（FN0002-BR22）

use std::time::Duration;

// バックエンドの待ち受けポート（フロントは http://localhost:8080 を呼ぶ）
pub const API_PORT: u16 = 8080;
// 8080 をほかのアプリが使っているときに代わりに使うポート（自分の PC だけ。公開している PC は 8080 のまま。FN0002-BR22）
pub const FALLBACK_PORTS: std::ops::RangeInclusive<u16> = 8081..=8099;

// 8080 で待ち受けている ari-works があるか（同じ PC で 2 つ目を起動したとき）。/api/server-info に答えるかで見る
pub fn ari_works_is_running(port: u16) -> bool {
  use std::io::{Read, Write};
  let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
  let Ok(mut stream) = std::net::TcpStream::connect_timeout(&addr, Duration::from_secs(1)) else {
    return false;
  };
  let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
  if stream
    .write_all(b"GET /api/server-info HTTP/1.0\r\nHost: localhost\r\n\r\n")
    .is_err()
  {
    return false;
  }
  let mut text = String::new();
  let _ = stream.take(4096).read_to_string(&mut text);
  text.contains("\"app\":\"ari-works\"")
}

pub fn port_is_free(port: u16) -> bool {
  std::net::TcpListener::bind(("127.0.0.1", port)).is_ok()
}

// 自分の PC のバックエンドのポートを決める。8080〜8099 のどれかを ari-works が使っていればエラー（2 つ起動すると
// 同じ DB をバッチが 2 重に動かすため）、ほかのアプリが使っていれば 8081〜8099 の空いているもの（FN0002-BR22）。
// 公開している PC（FN0005）はほかの PC に伝えた URL を変えないよう、決めたポート（既定 8080。FN0005-BR10）だけ
pub fn choose_port(fixed: Option<u16>) -> Result<u16, String> {
  // 1 つ目が代わりのポートで動いていることもあるので、使われているポートはすべて ari-works かを確かめる
  let ports = || std::iter::once(API_PORT).chain(FALLBACK_PORTS).chain(fixed);
  if ports().any(|port| !port_is_free(port) && ari_works_is_running(port)) {
    return Err("ari-works はもう起動しています（同じ PC で 2 つは起動できません）".to_string());
  }
  if let Some(port) = fixed {
    return if port_is_free(port) {
      Ok(port)
    } else {
      Err(format!(
        "ポート {port} をほかのアプリが使っています。この PC を公開しているので、{port} を空けるか、設定の「この PC の公開」でポートを変えてください"
      ))
    };
  }
  if port_is_free(API_PORT) {
    return Ok(API_PORT);
  }
  FALLBACK_PORTS
    .clone()
    .find(|port| port_is_free(*port))
    .ok_or_else(|| format!("ポート {API_PORT}〜{} がすべて使われています", FALLBACK_PORTS.end()))
}
