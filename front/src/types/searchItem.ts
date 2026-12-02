export interface SearchItem {
  // note / wiki / node
  viewType: string;
  // Note・Wiki はタイトル、ノードは folder/ からの相対パス
  name: string;
  nodeId: string;
  noteId: string;
  wikiId: string;
  // 表のページ（FN1101-BR10）。行で見つかったときは rowId も。ほかは空文字
  sheetId: string;
  rowId: string;
  // ノードの種類（folder / file）。Note・Wiki は空文字
  nodeType: string;
  // ノードの一致した場所。name（ファイル名・パス）/ content（ファイルの中身）。Note・Wiki は空文字
  matchType: string;
  // 更新日時（"YYYY/MM/DD HH:MM"。分からなければ空文字。FN0201-BR11）
  updatedAt: string;
}

export interface SearchResponse {
  searchItems: SearchItem[];
  // 多すぎて、どれかの種類を先頭の分だけにした（Note・Wiki は 200 件、名前は 300 件、中身は 200 件まで）
  truncated: boolean;
}
