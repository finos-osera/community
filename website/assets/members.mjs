// Official total per the December 2026 member briefing (nine Premier members).
// The public API is consent-filtered; its length is not total membership.
// Replace this override only when an authoritative total is available.
export const MEMBER_COUNT = 9;
export const MEMBERS_URL = 'https://api-gw.platform.linuxfoundation.org/project-service/v1/public/projects/lfcK5vEVcgon9SNzAg/members?status=Active&orderBy=name';

export function memberView(members) {
  const list = Array.isArray(members) ? members.filter(member => member && typeof member.Name === 'string' && member.Name.trim()) : [];
  const withLogo = [];
  const withoutLogo = [];
  for (const member of list) {
    if (typeof member.Logo === 'string' && member.Logo.trim()) withLogo.push(member);
    else withoutLogo.push(member);
  }
  return { count: MEMBER_COUNT, withLogo, withoutLogo };
}

function websiteUrl(site) {
  if (!site) return '';
  const value = String(site).trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  return 'https://' + value.replace(/^\/+/, '');
}

function nameFallback(name) {
  const span = document.createElement('span');
  span.className = 'name';
  span.textContent = name;
  return span;
}

// Balanced logo rows, 3–5 per line: an even count spreads equally (fewest per
// line, so each logo gets the most width); an odd count puts one fewer on the
// bottom line; up to 5 logos stay on a single line.
export function logoRows(count) {
  if (count <= 5) return [Math.max(count, 0)];
  if (count % 2 === 0) {
    for (let k = 3; k <= 5; k++) if (count % k === 0) return Array(count / k).fill(k);
  }
  for (let k = 4; k <= 5; k++) if ((count + 1) % k === 0) return [...Array((count + 1) / k - 1).fill(k), k - 1];
  const rows = Math.ceil(count / 5);
  const base = Math.floor(count / rows);
  const extra = count % rows;
  return Array.from({ length: rows }, (_, i) => base + (i < extra ? 1 : 0));
}

// Logos only look the same size when their areas roughly match, so height
// scales with 1/sqrt(aspect ratio): wide wordmarks render shorter, square
// marks taller. base is the page's own max-height for a logo; the result is
// clamped so no logo strays far from it.
export function logoHeight(ratio, base) {
  const r = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  return Math.round(Math.min(base * 1.2, Math.max(base * 0.5, base / Math.sqrt(r))));
}

function memberTile(member, root) {
  const name = member.Name.trim();
  const href = websiteUrl(member.Website);
  const tile = document.createElement(href ? 'a' : 'div');
  tile.className = 'mtile';
  if (href) {
    tile.href = href;
    tile.target = '_blank';
    tile.rel = 'noopener';
    tile.setAttribute('aria-label', name);
  }
  const membershipName = member.Membership && member.Membership.Name;
  if (membershipName && /general/i.test(membershipName)) tile.className += ' general';
  const img = document.createElement('img');
  img.src = member.Logo;
  img.alt = name;
  img.loading = 'lazy';
  img.addEventListener('error', () => {
    if (img.parentNode) img.parentNode.replaceChild(nameFallback(name), img);
  });
  img.addEventListener('load', () => {
    if (!img.naturalWidth || !img.naturalHeight) return;
    const base = parseFloat(getComputedStyle(img).maxHeight);
    if (!Number.isFinite(base) || base <= 0) return;
    img.style.height = logoHeight(img.naturalWidth / img.naturalHeight, base) + 'px';
    img.style.maxHeight = 'none';
  });
  tile.appendChild(img);
  if (membershipName && !root.hasAttribute('data-hide-tiers')) {
    const tier = document.createElement('span');
    tier.className = 'tier';
    tier.textContent = membershipName;
    tile.appendChild(tier);
  }
  return tile;
}

function renderLogos(root, members) {
  const fragment = document.createDocumentFragment();
  let start = 0;
  for (const size of logoRows(members.length)) {
    const row = document.createElement('div');
    row.className = 'member-row';
    row.dataset.cols = size;
    row.style.setProperty('--cols', size);
    for (const member of members.slice(start, start + size)) row.appendChild(memberTile(member, root));
    start += size;
    fragment.appendChild(row);
  }
  root.classList.add('balanced');
  root.replaceChildren(fragment);
}

function renderNames(root, members) {
  if (!root) return;
  root.replaceChildren();
  if (!members.length) {
    root.hidden = true;
    return;
  }
  root.hidden = false;
  root.append('Also members: ');
  members.forEach((member, index) => {
    const name = member.Name.trim();
    const href = websiteUrl(member.Website);
    if (href) {
      const link = document.createElement('a');
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = name;
      root.append(link);
    } else {
      root.append(name);
    }
    root.append(index < members.length - 1 ? ', ' : '.');
  });
}

// Injected by this module so balanced rows work on every page that renders
// member tiles, whichever stylesheets the page links.
const ROW_CSS = [
  '.member-tiles.balanced{display:flex;flex-direction:column}',
  '.member-tiles.balanced .member-row{display:grid;gap:inherit;grid-template-columns:repeat(var(--cols,5),minmax(0,1fr))}',
  '.member-tiles.balanced .member-row[data-cols="3"] .mtile img{max-height:48px}',
  '.member-tiles.balanced .member-row[data-cols="4"] .mtile img{max-height:42px}',
  '@media(max-width:900px){.member-tiles.balanced{display:grid;grid-template-columns:repeat(3,1fr)}.member-tiles.balanced .member-row{display:contents}}',
  '@media(max-width:620px){.member-tiles.balanced{grid-template-columns:1fr 1fr}}',
].join('\n');

async function mount() {
  const tiles = document.querySelector('[data-member-tiles]');
  if (!tiles) return;
  const style = document.createElement('style');
  style.textContent = ROW_CSS;
  document.head.appendChild(style);
  try {
    const response = await fetch(MEMBERS_URL);
    if (!response.ok) throw new Error('members ' + response.status);
    const members = await response.json();
    if (!Array.isArray(members)) throw new Error('Invalid member roster');
    const view = memberView(members);
    renderLogos(tiles, view.withLogo);
    renderNames(document.querySelector('[data-member-names]'), view.withoutLogo);
    const status = document.querySelector('[data-member-status]');
    if (status) status.textContent = `${view.count} members · Members include:`;
  } catch {
    const status = document.querySelector('[data-member-status]');
    if (status) status.textContent = `${MEMBER_COUNT} members · Members include those shown below. Live logo list unavailable; showing fallback logos.`;
  }
}

if (typeof document !== 'undefined') mount();
