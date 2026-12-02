// 추천 맛집 공감(좋아요) +1 (Netlify 서버 함수)
// 브라우저 → 이 함수 → Supabase RPC(increment_restaurant_likes) 순서로 처리한다.
//
// - 공감은 비밀번호가 필요 없다. 누구나 한 글에 공감할 수 있다.
// - 동시에 여러 명이 눌러도 수가 정확히 올라가도록, 단순 "읽고 +1 PATCH"가 아니라
//   DB의 원자적 증가 함수(RPC)를 호출한다. (SQL은 저장소 README/문서 참고)
// - Supabase 서버용 Secret 키를 사용한다. 브라우저에 노출하지 않는다.
//
// 호출: POST /api/like-restaurant  (netlify.toml에서 /.netlify/functions/로 연결)
// body(JSON): { id }
// 응답: { ok: true, likes: <증가 후 공감 수> }

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

export default async function handler(req) {
  if (req.method !== "POST") {
    return json(405, { ok: false, error: "POST만 허용됩니다." });
  }

  const url = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const key = (process.env.SUPABASE_SECRET_KEY || "").trim();
  if (!url || !key) {
    return json(500, { ok: false, error: "서버 설정 오류입니다. (환경변수 확인 필요)" });
  }

  let payload;
  try { payload = await req.json(); }
  catch { return json(400, { ok: false, error: "잘못된 요청입니다." }); }

  if (typeof payload !== "object" || payload === null) {
    return json(400, { ok: false, error: "잘못된 요청입니다." });
  }

  // id는 UUID 문자열 또는 정수 모두 허용 (스키마에 따라 다를 수 있음). 안전 문자만 통과.
  const idStr = typeof payload.id === "string" ? payload.id.trim() : String(payload.id ?? "");
  if (!idStr || !/^[0-9a-zA-Z-]{1,64}$/.test(idStr)) {
    return json(400, { ok: false, error: "잘못된 요청입니다." });
  }

  try {
    // 원자적 증가 RPC 호출. 함수는 증가 후의 likes 값을 돌려준다.
    const rpcRes = await fetch(`${url}/rest/v1/rpc/increment_restaurant_likes`, {
      method: "POST",
      headers: {
        "apikey": key,
        "authorization": `Bearer ${key}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({ row_id: idStr })
    });

    if (!rpcRes.ok) {
      return json(502, { ok: false, error: "공감에 실패했어요. 잠시 후 다시 시도해주세요." });
    }
    let result = null;
    try { result = await rpcRes.json(); } catch {}
    if (result == null) {
      return json(404, { ok: false, error: "없는 글이에요." });
    }
    const likes = Number(result);
    return json(200, { ok: true, likes: Number.isFinite(likes) ? likes : null });
  } catch (e) {
    return json(502, { ok: false, error: "공감 서버에 연결하지 못했어요. 잠시 후 다시 시도해주세요." });
  }
}
