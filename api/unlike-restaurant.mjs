// 추천 맛집 공감 취소(좋아요 -1) (Vercel 서버 함수)
// 브라우저 → 이 함수 → Supabase RPC(decrement_restaurant_likes) 순서로 처리한다.
//
// - 취소도 비밀번호가 필요 없다. (공감과 대칭)
// - 동시에 여러 요청이 와도 정확하도록 DB의 원자적 감소 함수(RPC)를 호출한다.
// - 감소 함수는 0 미만으로 내려가지 않도록 GREATEST(likes-1, 0)을 사용한다. (SQL은 문서 참고)
// - Supabase 서버용 Secret 키를 사용한다. 브라우저에 노출하지 않는다.
//
// 호출: POST /api/unlike-restaurant
// body(JSON): { id }
// 응답: { ok: true, likes: <감소 후 공감 수> }

function readBody(req) {
  if (req.body == null) return {};
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch { return null; } }
  return req.body;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "POST만 허용됩니다." });
  }

  const url = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const key = (process.env.SUPABASE_SECRET_KEY || "").trim();
  if (!url || !key) {
    return res.status(500).json({ ok: false, error: "서버 설정 오류입니다. (환경변수 확인 필요)" });
  }

  const payload = readBody(req);
  if (typeof payload !== "object" || payload === null) {
    return res.status(400).json({ ok: false, error: "잘못된 요청입니다." });
  }

  // id는 UUID 문자열 또는 정수 모두 허용 (스키마에 따라 다를 수 있음). 안전 문자만 통과.
  const idStr = typeof payload.id === "string" ? payload.id.trim() : String(payload.id ?? "");
  if (!idStr || !/^[0-9a-zA-Z-]{1,64}$/.test(idStr)) {
    return res.status(400).json({ ok: false, error: "잘못된 요청입니다." });
  }

  try {
    // 원자적 감소 RPC 호출. 함수는 감소 후의 likes 값을 돌려준다.
    const rpcRes = await fetch(`${url}/rest/v1/rpc/decrement_restaurant_likes`, {
      method: "POST",
      headers: {
        "apikey": key,
        "authorization": `Bearer ${key}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({ row_id: idStr })
    });

    if (!rpcRes.ok) {
      return res.status(502).json({ ok: false, error: "공감 취소에 실패했어요. 잠시 후 다시 시도해주세요." });
    }
    let result = null;
    try { result = await rpcRes.json(); } catch {}
    if (result == null) {
      return res.status(404).json({ ok: false, error: "없는 글이에요." });
    }
    const likes = Number(result);
    return res.status(200).json({ ok: true, likes: Number.isFinite(likes) ? likes : null });
  } catch (e) {
    return res.status(502).json({ ok: false, error: "공감 취소 서버에 연결하지 못했어요. 잠시 후 다시 시도해주세요." });
  }
}
