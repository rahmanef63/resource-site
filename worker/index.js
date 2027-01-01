import app from "vinext/server/fetch-handler";

const DEMO_HOST_REDIRECTS = {
  "demo-personal-branding.rahmanef.com": "https://os-personal-branding.rahmanef.com",
  "demo-konsultan.rahmanef.com": "https://os-konsultan.rahmanef.com",
  "demo-kreator.rahmanef.com": "https://os-kreator.rahmanef.com",
  "demo-wirausaha.rahmanef.com": "https://os-wirausaha.rahmanef.com",
  "demo-riset.rahmanef.com": "https://os-riset.rahmanef.com",
  "demo-agency.rahmanef.com": "https://os-agency.rahmanef.com",
  "demo-saas.rahmanef.com": "https://os-saas.rahmanef.com",
  "demo-nosion.rahmanef.com": "https://silong-os.vercel.app",
};

function resolveHostname(request) {
  const urlHost = new URL(request.url).hostname.toLowerCase();
  const headerHost = (request.headers.get("host") || "").split(":")[0].toLowerCase();
  if (DEMO_HOST_REDIRECTS[urlHost]) return urlHost;
  if (DEMO_HOST_REDIRECTS[headerHost]) return headerHost;
  if (urlHost === "127.0.0.1" || urlHost === "localhost") {
    const forwarded = (request.headers.get("x-forwarded-host") || "")
      .split(",")[0]
      .trim()
      .split(":")[0]
      .toLowerCase();
    if (DEMO_HOST_REDIRECTS[forwarded]) return forwarded;
  }
  return headerHost || urlHost;
}

const worker = {
  async fetch(request, env, ctx) {
    const hostname = resolveHostname(request);
    const targetOrigin = DEMO_HOST_REDIRECTS[hostname];
    if (targetOrigin) {
      const incoming = new URL(request.url);
      const dest = new URL(targetOrigin);
      dest.pathname = incoming.pathname;
      dest.search = incoming.search;
      return Response.redirect(dest.toString(), 307);
    }
    return app.fetch(request, env, ctx);
  },
};

export default worker;
