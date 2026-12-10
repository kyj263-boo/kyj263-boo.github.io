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

  // 다양한 음식 주제. 한 번 로드할 때 이 중 여러 개를 골라 각각 검색 → 합쳐서 섞으면
  // 하나의 피드 안에 여러 음식이 고르게 섞여 나온다.
  const DEFAULT_QUERIES = [
    "라면 먹방 쇼츠", "삼겹살 먹방 쇼츠", "치킨 먹방 쇼츠", "마라탕 먹방 쇼츠",
    "디저트 먹방 쇼츠", "분식 먹방 쇼츠", "중식 먹방 쇼츠", "회 먹방 쇼츠",
    "곱창 먹방 쇼츠", "피자 먹방 쇼츠", "떡볶이 먹방 쇼츠", "초밥 먹방 쇼츠",
    "햄버거 먹방 쇼츠", "케이크 먹방 쇼츠", "국밥 먹방 쇼츠", "엽기떡볶이 먹방 쇼츠"
  ];

  // 사용자가 q를 직접 주면 그 하나만 검색. 없으면 여러 키워드를 골라 섞는다.
  let userQ = "";
  if (typeof req.query?.q === "string") userQ = req.query.q;
  else if (req.url) { try { userQ = new URL(req.url, "http://x").searchParams.get("q") || ""; } catch {} }
  userQ = (userQ || "").trim().slice(0, 50);

  // 검색할 키워드 목록 결정
  let queries;
  if (userQ) {
    queries = [userQ];
  } else {
    // 기본: 서로 다른 4개 키워드를 무작위로 골라 다양하게
    const shuffled = DEFAULT_QUERIES.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    queries = shuffled.slice(0, 4);
  }
  // 키워드 1개면 넉넉히, 여러 개면 합쳐서 50개 안팎이 되도록 개수 배분
  const perQuery = queries.length === 1 ? 30 : Math.ceil(40 / queries.length);

  // 한 키워드로 유튜브 검색 → 영상 목록 반환
  async function searchOne(q) {
    const params = new URLSearchParams({
      key, part: "snippet", q, type: "video",
      videoDuration: "short", videoEmbeddable: "true",
      maxResults: String(perQuery), safeSearch: "moderate",
      regionCode: "KR", relevanceLanguage: "ko"
    });
    const url = "https://www.googleapis.com/youtube/v3/search?" + params.toString();
    const ytRes = await fetchWithTimeout(url, 9000);
    if (!ytRes.ok) { const e = new Error("yt"); e.status = ytRes.status; throw e; }
    const data = await ytRes.json();
    return (Array.isArray(data.items) ? data.items : [])
      .filter(it => it.id && it.id.videoId && it.snippet)
      .map(it => ({
        videoId: it.id.videoId,
        title: it.snippet.title || "",
        desc: it.snippet.description || "",
        channel: it.snippet.channelTitle || "",
        channelId: it.snippet.channelId || "",
        channelUrl: it.snippet.channelId ? `https://www.youtube.com/channel/${it.snippet.channelId}` : ""
      }));
  }

  try {
    // 여러 키워드를 병렬 검색. 일부 실패해도 성공한 것만 모은다.
    const settled = await Promise.allSettled(queries.map(searchOne));
    const ok = settled.filter(s => s.status === "fulfilled").map(s => s.value);
    if (ok.length === 0) {
      // 전부 실패: 할당량 초과(403)면 그 안내
      const status = settled.find(s => s.reason && s.reason.status)?.reason?.status;
      const msg = status === 403
        ? "오늘의 영상 검색 한도를 초과했어요. 내일 다시 시도해주세요."
        : "영상을 불러오지 못했어요. 잠시 후 다시 시도해주세요.";
      return res.status(502).json({ ok: false, error: msg });
    }

    // 중복 영상 제거 (키워드 간 겹칠 수 있음)
    const seen = new Set();
    let results = [];
    ok.flat().forEach(v => { if (!seen.has(v.videoId)) { seen.add(v.videoId); results.push(v); } });

    // 무작위로 섞어 여러 음식이 고르게 섞이도록
    for (let i = results.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [results[i], results[j]] = [results[j], results[i]];
    }

    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ ok: true, queries, items: results });
  } catch (e) {
    return res.status(502).json({ ok: false, error: "영상 검색 서버에 연결하지 못했어요. 잠시 후 다시 시도해주세요." });
  }
}
