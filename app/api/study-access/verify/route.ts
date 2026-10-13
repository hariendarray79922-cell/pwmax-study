import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
const VPS_VERIFY = "https://stage-data.pwmax.live/v1/study-access/verify";

export async function POST(req: NextRequest) {
  // This first-party route is only for the key page's explicit status check.
  // Study navigations call VPS directly from middleware, not through pwmax.live.
  const origin = req.headers.get("origin");
  if (origin && origin !== "https://study.pwmax.live") {
    return NextResponse.json({valid:false}, {status:403,headers:{"Cache-Control":"private, no-store"}});
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    // During staged rollout retain the existing valid legacy access check.
    // Once the VPS gate is explicitly enabled, every key check is VPS-only.
    const target = process.env.PWMAX_STUDY_GATE_ENABLED === "1"
      ? VPS_VERIFY : "https://pwmax.live/api/access/verify";
    const response = await fetch(target, {
      method: "POST",
      headers: {cookie:req.headers.get("cookie")||"",accept:"application/json"},
      redirect:"manual",cache:"no-store",signal:controller.signal,
    });
    let status = response.status===200?200:response.status===401?401:503;
    let body = status===200 ? await response.json().catch(()=>null) : null;
    // Legacy grants remain valid through their own expiry during cutover.
    // Only perform this compatibility call for an existing signed legacy cookie.
    if (status === 401 && target === VPS_VERIFY &&
        req.cookies.has("pwmax_access") && !req.cookies.has("pwmax_edge_access")) {
      const old = await fetch("https://pwmax.live/api/access/verify", {
        method:"POST", headers:{cookie:req.headers.get("cookie")||"",accept:"application/json"},
        cache:"no-store",redirect:"manual",signal:controller.signal,
      });
      status = old.status===200?200:old.status===401?401:503;
      body = status===200 ? await old.json().catch(()=>null) : null;
    }
    if (status===200 && body?.valid===true && Number(body.expiresAt)>Date.now()) {
      return NextResponse.json({valid:true,expiresAt:body.expiresAt},{status:200,headers:{"Cache-Control":"private, no-store"}});
    }
    return NextResponse.json({valid:false},{status:status===200?503:status,headers:{"Cache-Control":"private, no-store"}});
  } catch {
    return NextResponse.json({valid:false,unavailable:true},{status:503,headers:{"Cache-Control":"private, no-store"}});
  } finally {
    clearTimeout(timeout);
  }
}
