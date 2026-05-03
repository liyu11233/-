import { getXhsNoteId, pickXhsNoteLinks } from "./xhsCollectedNote.js";

export function createXhsProfileModalTargets(anchors, limit = 10) {
  return pickXhsNoteLinks(anchors)
    .slice(0, limit)
    .map((url, index) => ({
      noteId: getXhsNoteId(url),
      openMode: "profile-modal",
      ordinal: index + 1,
      url
    }));
}

export function isReadableXhsModalSnapshot(snapshot) {
  return Boolean(snapshot?.hasDetailContainer && clean(snapshot.title) && clean(snapshot.body));
}

export function selectXhsChromePageTarget(targets, preferredUrl) {
  const pages = targets.filter((target) => target.type === "page");
  const preferredPath = readUrlPath(preferredUrl);

  return (
    pages.find((target) => readUrlPath(target.url) === preferredPath) ??
    pages.find((target) => String(target.url ?? "").includes("/user/profile/")) ??
    pages.find((target) => String(target.url ?? "").includes("xiaohongshu.com")) ??
    pages[0]
  );
}

export function selectXhsDetailPageTarget(targets, noteId) {
  const text = String(noteId ?? "");
  return targets.find((target) => {
    const url = String(target.url ?? "");
    return target.type === "page" && (/\/explore\/|\/discovery\/item\//.test(url)) && url.includes(text);
  });
}

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function readUrlPath(value) {
  try {
    return new URL(value).pathname;
  } catch {
    return String(value ?? "").split("?")[0];
  }
}
