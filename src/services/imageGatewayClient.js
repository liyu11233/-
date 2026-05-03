export async function getImageGatewayStatus({ fetchImpl = globalThis.fetch } = {}) {
  const response = await fetchImpl("/api/image/status");

  if (!response.ok) {
    throw new Error("生图网关状态读取失败");
  }

  return response.json();
}

export async function requestImageGeneration(input, { fetchImpl = globalThis.fetch } = {}) {
  const response = await fetchImpl("/api/image/generate", {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(input)
  });
  const payload = await response.json().catch(() => null);

  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error ?? "MiniMax 生图失败");
  }

  return payload;
}
