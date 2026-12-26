// Keep the OAuth callback self-contained. No identity, credentials or remote assets.
export function signInReturn(status: number, android: boolean, needsName = false) {
  const ok = status === 200;
  const title = ok ? (needsName ? 'Choose your name' : 'You’re signed in')
    : status === 410 ? 'Link expired' : status === 404 ? 'Create a profile' : 'Sign-in interrupted';
  const message = ok ? (needsName ? 'Pick your player name in the game to finish setting up your profile.'
    : 'Return to the game to load your saved progress.')
    : status === 404 ? 'Choose Sign up in the game to create a profile for this Google account.'
    : 'Start a new Google sign-in from the game.';
  const action = android
    ? '<a href="intent://ranked-auth/complete#Intent;scheme=penfightaurawars;package=com.penfightroyale.game;end">Return to game <span aria-hidden="true">→</span></a><small>If the game doesn’t open, switch back to it manually.</small>'
    : '<strong>Switch back to the game tab</strong><small>You can close this tab.</small>';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#131219"><meta name="robots" content="noindex">
<title>${title} · Pen Fight Aura Wars</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;padding:24px 18px;display:grid;place-items:center;color:#eee9df;
font:16px system-ui,sans-serif;background:radial-gradient(ellipse at 0 15%,#28314c,transparent 58%),
radial-gradient(ellipse at 100% 95%,#3b252a,transparent 52%),#131219}
main{--blue:#a3bcff;--coral:#ff9d81;--accent:${ok ? 'var(--blue)' : 'var(--coral)'};
width:min(100%,390px);text-align:center}
header{display:flex;align-items:center;justify-content:center;gap:8px;margin-bottom:24px}
svg{width:66px;height:66px}
b{font:bold italic 29px/.95 system-ui;letter-spacing:-1.6px}
b span{display:block;color:#ffb296;font:800 12px/1.7 system-ui;letter-spacing:4px}
section{position:relative;overflow:hidden;padding:36px 22px 24px;background:#201e28;border:1px solid #514b5d;
border-top:3px solid var(--accent);box-shadow:0 18px 42px #08070c66}
section:before{content:'';position:absolute;right:0;top:0;width:94px;height:78px;
background:repeating-linear-gradient(135deg,#ffffff16 0 2px,transparent 2px 11px);clip-path:polygon(0 0,100% 0,100% 100%)}
.status{font:700 12px monospace;letter-spacing:2px;text-transform:uppercase;color:var(--accent)}
h1{font-size:clamp(26px,8vw,35px);margin:10px 0;letter-spacing:-1.2px;line-height:1.08}
p{max-width:30ch;margin:14px auto 26px;line-height:1.5;color:#d4cfda}
a,strong{display:flex;align-items:center;justify-content:center;gap:14px;padding:14px 8px;min-height:56px;
background:var(--accent);color:#14131b;font-weight:800;text-decoration:none;
clip-path:polygon(12px 0,100% 0,100% calc(100% - 12px),calc(100% - 12px) 100%,0 100%,0 12px)}
a span{font-size:24px;line-height:1}a:active,a:focus-visible{background:white;box-shadow:inset 0 0 0 4px var(--accent)}
strong{background:none;border-block:1px solid #514b5d;color:var(--accent);clip-path:none}
small{display:block;margin:16px auto 0;color:#bbb6c7;line-height:1.5;max-width:31ch}
@media(prefers-reduced-motion:no-preference){svg{animation:stamp .38s ease-out}
@keyframes stamp{from{transform:translate(-12px,10px) rotate(-18deg) scale(.7)}to{transform:none}}}
</style></head><body><main>
<header><svg aria-hidden="true" viewBox="0 0 128 128">
<path fill="#a3bcff" d="M14 66 41 24 70 16 61 29 49 33 29 64 41 94 34 105Z"/>
<path fill="#ff9d81" d="M114 62 87 104 58 112 67 99 79 95 99 64 87 34 94 23Z"/>
<path fill="#eef0ff" d="M91 24 64 42 49 63 56 68 73 53Z"/>
<path fill="#a3bcff" d="M91 24 73 53 62 73 75 80 86 59Z"/>
<path fill="#ff9d81" d="M47 68 72 83 64 96 39 81Z"/>
<path fill="#ffc88f" d="M44 74 69 89 67 92 42 77ZM101 11 104 19 112 22 104 25 101 33 98 25 90 22 98 19Z"/>
<path fill="#17151e" d="M68 57 73 56 75 61 70 64 66 61Z"/>
</svg><b>PEN FIGHT<span>AURA WARS</span></b></header>
<section><div class="status">${ok ? '✓ Google verified' : 'Google sign-in'}</div>
<h1>${title}</h1><p>${message}</p>${action}</section></main></body></html>`;
}
