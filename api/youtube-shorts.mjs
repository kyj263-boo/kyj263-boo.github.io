// 먹방 숏츠 검색 (Vercel 서버 함수) - YouTube Data API v3 사용
// 브라우저 → 이 함수 → YouTube Data API 순서로 호출한다.
//
// - YouTube API 키는 서버 환경변수(YOUTUBE_API_KEY)로만 읽는다. 브라우저에 노출하지 않는다.
// - 브라우저가 유튜브를 직접 부르면 키가 노출되므로 서버 함수를 거친다.
// - 외부 패키지 없이 Node 내장 fetch로 호출한다.
//
// 호출: GET /api/youtube-shorts?q=먹방
// 응답: { ok: true, items: [{ videoId, title, channel, channelId, channelUrl }] }

function fetchWithTimeout(url, timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  return fetch(url, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

export default async function handler(req, res) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) {
    return res.status(500).json({ ok: false, error: "서버 설정 오류입니다. (환경변수 확인 필요)" });
  }

  // 검색어: 쿼리로 받되 길이 제한. 없으면 여러 먹방 키워드 중 하나를 무작위로 골라
  // 열 때마다 주제가 다양해지도록 한다.
  const DEFAULT_QUERIES = [
    "먹방 쇼츠", "라면 먹방 쇼츠", "삼겹살 먹방 쇼츠", "치킨 먹방 쇼츠",
    "마라탕 먹방 쇼츠", "디저트 먹방 쇼츠", "분식 먹방 쇼츠", "중식 먹방 쇼츠",
    "회 먹방 쇼츠", "곱창 먹방 쇼츠", "피자 먹방 쇼츠", "떡볶이 먹방 쇼츠"
  ];
  let q = "";
  if (typeof req.query?.q === "string") q = req.query.q;
  else if (req.url) { try { q = new URL(req.url, "http://x").searchParams.get("q") || ""; } catch {} }
  q = (q || "").trim().slice(0, 50);
  if (!q) q = DEFAULT_QUERIES[Math.floor(Math.random() * DEFAULT_QUERIES.length)];

  // search.list: 짧은 영상(4분 미만)·관련성순. videoEmbeddable=true 로 임베드 가능한 것만.
  const params = new URLSearchParams({
    key,
    part: "snippet",
    q,
    type: "video",
    videoDuration: "short",
    videoEmbeddable: "true",
    maxResults: "50",
    safeSearch: "moderate",
    regionCode: "KR",
    relevanceLanguage: "ko"
  });
  const url = "https://www.googleapis.com/youtube/v3/search?" + params.toString();

  try {
    const ytRes = await fetchWithTimeout(url, 9000);
    if (!ytRes.ok) {
      // 할당량 초과(403) 등은 상태로 구분해 안내
      const status = ytRes.status;
      let msg = "영상을 불러오지 못했어요. 잠시 후 다시 시도해주세요.";
      if (status === 403) msg = "오늘의 영상 검색 한도를 초과했어요. 내일 다시 시도해주세요.";
      return res.status(502).json({ ok: false, error: msg });
    }
    const data = await ytRes.json();
    const items = Array.isArray(data.items) ? data.items : [];

    const results = items
      .filter(it => it.id && it.id.videoId && it.snippet)
      .map(it => ({
        videoId: it.id.videoId,
        title: it.snippet.title || "",
        desc: it.snippet.description || "",
        channel: it.snippet.channelTitle || "",
        channelId: it.snippet.channelId || "",
        channelUrl: it.snippet.channelId
          ? `https://www.youtube.com/channel/${it.snippet.channelId}`
          : ""
      }));

    // 결과를 무작위로 섞어 열 때마다 순서가 달라지게 (Fisher-Yates)
    for (let i = results.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [results[i], results[j]] = [results[j], results[i]];
    }

    // 캐시하지 않음: 매번 다른 키워드/순서로 신선하게 보여주기 위해
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ ok: true, query: q, items: results });
  } catch (e) {
    return res.status(502).json({ ok: false, error: "영상 검색 서버에 연결하지 못했어요. 잠시 후 다시 시도해주세요." });
  }
}
