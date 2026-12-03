import { useRef, useState } from "react";

import { search } from "@/api/home";
import { useApp } from "@/app/AppContext";
import { setPreference, usePreferences } from "@/app/preferences";
import { useOpenAriLink } from "@/app/useAriLink";
import Kbd from "@/components/common/Kbd";
import { parseAriLink } from "@/lib/ariLink";
import { type SearchArea, searchTypesFor } from "@/lib/searchArea";
import FavoriteSidebar from "@/pages/home/FavoriteSidebar";
import HomeGettingStarted from "@/pages/home/HomeGettingStarted";
import HomeTasks from "@/pages/home/HomeTasks";
import HomeWatches from "@/pages/home/HomeWatches";
import RecentUpdates from "@/pages/home/RecentUpdates";
import SearchAreaTabs from "@/pages/home/SearchAreaTabs";
import SearchBar from "@/pages/home/SearchBar";
import SearchPeriodFilter, { NO_PERIOD, periodLabel, periodRange, type SearchPeriod } from "@/pages/home/SearchPeriodFilter";
import SearchResult from "@/pages/home/SearchResult";
import SearchTypeFilter from "@/pages/home/SearchTypeFilter";
import { useNavigation } from "@/shortcut/useNavigation";
import type { SearchItem } from "@/types/searchItem";

// 検索語の長さの上限（サーバーの service/home.rs の KEYWORD_MAX_CHARS と同じ）
const KEYWORD_MAX_CHARS = 200;

// 画面の移動の数字はヘッダーに出ている画面の数（Docs を使う設定かで変わる）
const tips = (pages: number): { keys: string[]; label: string }[] => [
  { keys: ["Ctrl", "P"], label: "探して開く" },
  { keys: ["Alt", `1〜${pages}`], label: "画面の移動" },
  { keys: ["?"], label: "ショートカット一覧" },
];

function Home() {
  const { showMessage } = useApp();
  const navigation = useNavigation();
  const [result, setResult] = useState<{
    keyword: string;
    period: string;
    items: SearchItem[];
    truncated: boolean;
  } | null>(null);
  // 続けて探したとき、前の検索の答えが後から届いても使わない（最後に探したものだけを出す）
  const searchSeq = useRef(0);
  // 更新日の期間（覚えない。FN0201-BR11）
  const [period, setPeriod] = useState<SearchPeriod>(NO_PERIOD);
  const [searching, setSearching] = useState(false);

  // 探す場所と、Folder のときの種類（この PC に覚える。FN0201-BR09）。名前だけで探すのは Folder のときだけ（BR10）
  const preferences = usePreferences();
  const { searchArea, searchTypes } = preferences;
  const searchNameOnly = searchArea === "folder" && preferences.searchNameOnly;

  const openAriLink = useOpenAriLink();

  const handleSearch = async (
    keyword: string,
    {
      area = searchArea,
      types = searchTypes,
      nameOnly = preferences.searchNameOnly,
      searchPeriod = period,
    }: { area?: SearchArea; types?: typeof searchTypes; nameOnly?: boolean; searchPeriod?: SearchPeriod } = {},
  ) => {
    // ari-works の中のリンク（ari://…。FN0004）を貼って Enter なら、探さずにそこへ移る
    const link = keyword ? parseAriLink(keyword) : null;
    if (link) {
      openAriLink(link);
      return;
    }
    if ([...keyword].length > KEYWORD_MAX_CHARS) {
      showMessage("error", `検索語は ${KEYWORD_MAX_CHARS} 文字までにしてください`);
      return;
    }
    const seq = ++searchSeq.current;
    setSearching(true);
    try {
      const response = await search(keyword, searchTypesFor(area, types), area === "folder" && nameOnly, periodRange(searchPeriod));
      if (seq !== searchSeq.current) {
        return;
      }
      setResult({
        keyword,
        period: searchPeriod.preset ? periodLabel(searchPeriod) : "",
        items: response.searchItems,
        truncated: response.truncated,
      });
    } catch (error) {
      console.error(error);
      if (seq === searchSeq.current) {
        showMessage("error", "検索に失敗しました");
      }
    } finally {
      if (seq === searchSeq.current) {
        setSearching(false);
      }
    }
  };

  // 探す場所を変える。検索した結果を出しているときは、その場所で探し直す
  const changeArea = (area: SearchArea) => {
    setPreference("searchArea", area);
    if (result && (result.keyword || period.preset)) {
      void handleSearch(result.keyword, { area });
    }
  };

  return (
    <div className="flex h-full">
      <FavoriteSidebar />
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl px-6 pt-8 pb-12">
          {/* 挨拶などは出さず、検索欄を上に置く（ホームにはいろいろな情報を並べるため） */}
          {/* 検索欄・検索結果は読みやすい幅で中央に。最近更新されたものは広い幅を使う */}
          <div className="mx-auto flex max-w-2xl items-center gap-2">
            <div className="min-w-0 flex-1">
              <SearchBar
                searching={searching}
                nameOnly={searchNameOnly}
                allowEmpty={period.preset !== ""}
                onSearch={(keyword) => void handleSearch(keyword)}
                onClear={() => setResult(null)}
              />
            </div>
            <SearchPeriodFilter
              value={period}
              onChange={(next) => {
                setPeriod(next);
                // 結果を出しているとき・期間だけで探すときは、選んだ期間で探し直す
                if (result) {
                  if (result.keyword || next.preset) {
                    void handleSearch(result.keyword, { searchPeriod: next });
                  } else {
                    setResult(null);
                  }
                } else if (next.preset) {
                  void handleSearch("", { searchPeriod: next });
                }
              }}
            />
            {searchArea === "folder" && (
              <SearchTypeFilter
                value={searchTypes}
                nameOnly={searchNameOnly}
                onChange={(types) => {
                  setPreference("searchTypes", types);
                  // 検索した結果を出しているときは、選んだ種類で探し直す
                  if (result) {
                    void handleSearch(result.keyword, { types });
                  }
                }}
                onNameOnlyChange={(nameOnly) => {
                  setPreference("searchNameOnly", nameOnly);
                  if (result) {
                    void handleSearch(result.keyword, { nameOnly });
                  }
                }}
              />
            )}
          </div>
          <div className="mx-auto mt-3 max-w-2xl">
            <SearchAreaTabs value={searchArea} onChange={changeArea} />
          </div>

          {result ? (
            <div className="mx-auto mt-8 max-w-2xl">
              <SearchResult
                area={searchArea}
                onAreaChange={changeArea}
                keyword={result.keyword}
                period={result.period}
                items={result.items}
                truncated={result.truncated}
              />
            </div>
          ) : (
            <>
            <ul className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
              {tips(navigation.length).map((tip) => (
                <li key={tip.label} className="flex items-center gap-1.5">
                  {tip.keys.map((key) => (
                    <Kbd key={key}>{key}</Kbd>
                  ))}
                  <span className="ml-0.5">{tip.label}</span>
                </li>
              ))}
            </ul>
            <HomeGettingStarted />
            <HomeTasks />
            <HomeWatches />
            <RecentUpdates />
            </>
          )}
        </div>
      </main>
    </div>
  );
}

export default Home;
