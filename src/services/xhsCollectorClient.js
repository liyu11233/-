export async function requestXhsAutoCollection(input, { fetchImpl = globalThis.fetch } = {}) {
  return requestAutoCollection("xiaohongshu", input, { fetchImpl });
}

export async function requestAutoCollection(platform, input, { fetchImpl = globalThis.fetch } = {}) {
  const endpoint = platform === "douyin" ? "/api/douyin/collect" : "/api/xhs/collect";
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(input)
  });
  const payload = await response.json().catch(() => null);

  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error ?? "自动采集失败");
  }

  return payload;
}
