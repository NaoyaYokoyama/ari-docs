import { post } from "@/api/client";
import { notifyFavoritesChanged } from "@/app/favorites";
import type { CreateFavoriteResponse } from "@/types/favorite";

// 変えたら、お気に入りバー・ホームの一覧・ほかのタブに知らせる（FN0601-BR09）
function changed<T>(result: T) {
  notifyFavoritesChanged();
  return result;
}

export function createFavoriteNode(
  path: string,
) {
  return post<CreateFavoriteResponse>("/api/favorite/node/create", {
    path,
  }).then(changed);
}

export function createFavoriteWiki(
  id: string,
) {
  return post<CreateFavoriteResponse>("/api/favorite/wiki/create", {
    id,
  }).then(changed);
}

export function createFavoriteNote(
  id: string,
) {
  return post<CreateFavoriteResponse>("/api/favorite/note/create", {
    id,
  }).then(changed);
}

export function deleteFavorite(
  favoriteId: string,
) {
  return post("/api/favorite/delete", {
    favoriteId,
  }).then(changed);
}

// 並べ替え（FN0601-BR08）。上からの順に favoriteId を渡す
export function updateFavoriteOrder(favoriteIds: string[]) {
  return post("/api/favorite/order", { favoriteIds }).then(changed);
}
