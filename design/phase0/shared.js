/*
 * Phase 0 design directions: shared sample data and icons.
 *
 * Team and event names are Antaragni's own (Marketing, Public Relations,
 * Events, Competitions, Finance, Show Management, Hospitality & Transport;
 * Pronites, Kavi Sammelan & Mushaira, Synchronicity, Comedy Night, Mridaksh).
 * How they split into sub-teams, every person's name, and every task are
 * invented sample data.
 */

const SAMPLE = {
  space: "Antaragni '26",
  daysLeft: 23,
  asOf: 'Friday 30 October',
  updated: '19:24',
  coordinator: 'Aditi Rao',
  teams: [
    {
      id: 'mkt', name: 'Marketing', head: 'Ishaan Mehta', health: 'blocked', done: 5, total: 14,
      kids: [
        { id: 'title', name: 'Title sponsorship', head: 'Ishaan Mehta', health: 'risk', done: 1, total: 4 },
        { id: 'cospon', name: 'Co-sponsors', head: 'Karthik Reddy', health: 'blocked', done: 2, total: 6, blockedN: 1 },
        { id: 'inkind', name: 'In-kind partners', head: 'Zoya Ansari', health: 'ok', done: 2, total: 4 },
      ],
    },
    {
      id: 'pr', name: 'Public Relations', head: 'Sneha Kulkarni', health: 'ok', done: 9, total: 13,
      kids: [
        { id: 'ca', name: 'Campus ambassadors', head: 'Varun Malhotra', health: 'ok', done: 4, total: 5 },
        { id: 'media', name: 'Media partners', head: 'Sneha Kulkarni', health: 'ok', done: 3, total: 4 },
        { id: 'social', name: 'Social media', head: 'Tara Menon', health: 'ok', done: 2, total: 4 },
      ],
    },
    {
      id: 'events', name: 'Events', head: 'Arnav Gupta', health: 'risk', done: 11, total: 21,
      kids: [
        { id: 'kavi', name: 'Kavi Sammelan & Mushaira', head: 'Rhea Dubey', health: 'ok', done: 3, total: 5 },
        { id: 'sync', name: 'Synchronicity finale', head: 'Aarav Shah', health: 'risk', done: 2, total: 6, overdueN: 1 },
        { id: 'mridaksh', name: 'Mridaksh', head: 'Kavya Bhat', health: 'ok', done: 3, total: 5 },
        { id: 'comp', name: 'Competitions', head: 'Arnav Gupta', health: 'ok', done: 3, total: 5 },
      ],
    },
    {
      id: 'show', name: 'Show Management', head: 'Tanvi Joshi', health: 'blocked', done: 6, total: 17,
      kids: [
        { id: 'pronites', name: 'Pronites', head: 'Kunal Bansal', health: 'ok', done: 2, total: 6 },
        { id: 'comedy', name: 'Comedy Night', head: 'Ritika Sen', health: 'ok', done: 2, total: 4 },
        { id: 'stage', name: 'Stage & sound', head: 'Dhruv Saxena', health: 'blocked', done: 2, total: 7, overdueN: 1, blockedN: 1 },
      ],
    },
    {
      id: 'hosp', name: 'Hospitality & Transport', head: 'Rohit Yadav', health: 'risk', done: 8, total: 16,
      kids: [
        { id: 'accom', name: 'Accommodation', head: 'Neha Sinha', health: 'risk', done: 2, total: 5, overdueN: 1 },
        { id: 'pickup', name: 'Guest pick-ups', head: 'Rohit Yadav', health: 'ok', done: 3, total: 5 },
        { id: 'food', name: 'Food stalls', head: 'Mohit Arora', health: 'ok', done: 2, total: 4 },
        { id: 'med', name: 'Medical desk', head: 'Rohit Yadav', health: 'ok', done: 1, total: 2 },
      ],
    },
    {
      id: 'fin', name: 'Finance', head: 'Meghna Iyer', health: 'risk', done: 4, total: 9,
      kids: [
        { id: 'budget', name: 'Budget & approvals', head: 'Meghna Iyer', health: 'risk', done: 2, total: 5 },
        { id: 'vendors', name: 'Vendor payments', head: 'Yash Agarwal', health: 'ok', done: 2, total: 4 },
      ],
    },
  ],
  // `from` cannot finish until `to` does.
  deps: [
    { from: 'accom', to: 'title', note: 'Guest-house budget comes from the title sponsor' },
    { from: 'stage', to: 'budget', note: 'Generator quote needs Finance approval' },
  ],
  attention: [
    { health: 'blocked', title: 'Barricades for OAT front row', team: 'Stage & sound', owner: 'Pooja Verma', why: 'Vendor has not confirmed numbers', due: -1 },
    { health: 'risk', title: 'Confirm finalist bands', team: 'Synchronicity finale', owner: 'Aarav Shah', why: null, due: -2 },
    { health: 'risk', title: 'Confirm guest-house block', team: 'Accommodation', owner: 'Neha Sinha', why: null, due: -1 },
    { health: 'risk', title: 'Close title sponsor', team: 'Title sponsorship', owner: 'Ishaan Mehta', why: null, due: 2 },
    { health: 'risk', title: 'Get generator quote approved', team: 'Budget & approvals', owner: 'Meghna Iyer', why: null, due: 2 },
    { health: 'blocked', title: 'Get co-sponsor MoU signed', team: 'Co-sponsors', owner: 'Karthik Reddy', why: 'Waiting on the Dean of Students office', due: 3 },
  ],
  selected: {
    id: 'stage', name: 'Stage & sound', parent: 'Show Management', head: 'Dhruv Saxena',
    health: 'blocked', done: 2, total: 7, overdue: 1, blocked: 1,
    people: ['Dhruv Saxena', 'Pooja Verma', 'Siddharth Nair', 'Nikhil Chauhan', 'Ananya Pillai'],
    waitsOn: 'Budget & approvals',
    tasks: [
      { title: 'Barricades for OAT front row', owner: 'Pooja Verma', status: 'blocked', due: -1, why: 'Vendor has not confirmed numbers' },
      { title: 'Two extra 32A power lines for monitors', owner: 'Dhruv Saxena', status: 'todo', due: 2, why: null },
      { title: 'Line-check schedule for Pronite 1', owner: 'Siddharth Nair', status: 'doing', due: 6, why: null },
      { title: 'Truss load certificate', owner: 'Nikhil Chauhan', status: 'doing', due: 9, why: null },
      { title: 'Lighting cue sheet', owner: 'Ananya Pillai', status: 'doing', due: 12, why: null },
      { title: 'Stage plot v3 signed off', owner: 'Dhruv Saxena', status: 'done', due: -3, why: null },
      { title: 'Sound vendor shortlisted', owner: 'Dhruv Saxena', status: 'done', due: -8, why: null },
    ],
  },

  // ---------------------------------------------------------------- chat
  me: 'Kunal Bansal',
  groups: [
    { name: "Antaragni '26", lead: 'Aditi Rao', people: 86, unread: 0, mode: 'announce', last: 'Aditi: Core meet moved to 9 pm, LHC' },
    { name: 'Show Management', lead: 'Tanvi Joshi', people: 15, unread: 3, mode: 'all', last: 'Siddharth: Can take the 5 am load-in…', active: true },
    { name: 'Pronites', lead: 'Kunal Bansal', people: 6, unread: 0, mode: 'all', last: 'You: Artist rider is in the drive', mine: true },
  ],
  privates: [
    { name: 'Tanvi Joshi', unread: 1, last: 'Can you cover the 4 pm call?' },
    { name: 'Meghna Iyer', unread: 0, last: 'Quote received, checking now' },
  ],
  group: {
    name: 'Show Management', lead: 'Tanvi Joshi', people: 15, mode: 'Everyone can post',
    members: [
      ['Tanvi Joshi', 'Head'], ['Kunal Bansal', 'Pronites'], ['Ritika Sen', 'Comedy Night'],
      ['Dhruv Saxena', 'Stage & sound'], ['Pooja Verma', 'Stage & sound'], ['Siddharth Nair', 'Stage & sound'],
      ['Ayaan Khan', 'Pronites'], ['Nikhil Chauhan', 'Stage & sound'], ['Ananya Pillai', 'Stage & sound'],
    ],
  },
  pinned: { who: 'Tanvi Joshi', text: 'Pronite 1 run-of-show is final. Load-in at the OAT starts 2 pm on the day. Nobody goes on stage without a crew band.' },
  messages: [
    { day: 'Yesterday' },
    { who: 'Tanvi Joshi', role: 'Head', at: '9:14 pm', text: 'Pronite 1 run-of-show is final. Load-in at the OAT starts 2 pm on the day. Nobody goes on stage without a crew band.', pinned: true, reactions: [['Seen', 14]] },
    { day: 'Today' },
    { who: 'Kunal Bansal', at: '6:42 pm', text: 'Sound vendor sent the revised stage plot. Monitors move downstage, so we need two extra 32A lines.', file: { name: 'Stage-plot-v3.pdf', size: '1.2 MB' } },
    { who: 'Dhruv Saxena', at: '6:47 pm', reply: { who: 'Kunal Bansal', text: 'Sound vendor sent the revised stage plot…' }, text: '@Kunal two extra lines changes the generator quote. Raising it with Finance now.', mention: '@Kunal', task: { title: 'Two extra 32A power lines for monitors', team: 'Stage & sound', status: 'todo', due: 2 }, reactions: [['+1', 3]] },
    { unread: 3 },
    { who: 'Pooja Verma', at: '7:05 pm', blocked: { title: 'Barricades for OAT front row', why: 'Vendor has not confirmed numbers. We need 40 m, they are offering 25.', due: -1 } },
    { who: 'Ayaan Khan', at: '7:11 pm', photo: true, text: 'Truss is up on the left wing. Right wing tomorrow morning.', reactions: [['Seen', 6], ['On it', 1]] },
    { who: 'Ritika Sen', at: '7:20 pm', deleted: true },
    { who: 'Siddharth Nair', at: '7:24 pm', text: 'Can take the 5 am load-in shift on day 1. Put me down.', reactions: [['+1', 2]] },
  ],
};

const HEALTH_WORD = { ok: 'On track', risk: 'At risk', blocked: 'Blocked' };
const STATUS_WORD = { todo: 'To do', doing: 'Doing', done: 'Done', blocked: 'Blocked' };

function dueWord(d) {
  if (d < -1) return `Overdue by ${-d} days`;
  if (d === -1) return 'Overdue by 1 day';
  if (d === 0) return 'Due today';
  if (d === 1) return 'Due tomorrow';
  return `Due in ${d} days`;
}

function initials(name) {
  return name.split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase();
}

function first(name) {
  return name.split(' ')[0];
}

/** Status shape: circle = on track, diamond = at risk, square = blocked. */
function shape(health, size = 10) {
  const s = size;
  if (health === 'ok') return `<svg class="shp ${health}" width="${s}" height="${s}" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="4.2"/></svg>`;
  if (health === 'risk') return `<svg class="shp ${health}" width="${s}" height="${s}" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 .4 9.6 5 5 9.6.4 5z"/></svg>`;
  return `<svg class="shp ${health}" width="${s}" height="${s}" viewBox="0 0 10 10" aria-hidden="true"><rect x=".9" y=".9" width="8.2" height="8.2"/></svg>`;
}

/** Shape plus word, so status never relies on colour alone. */
function mark(health, cls = '') {
  return `<span class="mark ${health} ${cls}">${shape(health)}<span>${HEALTH_WORD[health]}</span></span>`;
}

/* One icon set, drawn for this project on a 20px grid with a 1.6px stroke. */
const ICON_PATHS = {
  search: '<circle cx="8.6" cy="8.6" r="5.4"/><path d="m12.6 12.6 4.6 4.6"/>',
  pin: '<path d="M7.4 2.8h5.2M8.4 2.8l-.6 5.6-3 2.6v1.2h10.4V11l-3-2.6-.6-5.6M10 12.2v5"/>',
  clip: '<path d="m15.6 9.4-5.8 5.8a3.6 3.6 0 0 1-5.1-5.1l6.2-6.2a2.4 2.4 0 0 1 3.4 3.4l-6 6a1.2 1.2 0 0 1-1.7-1.7l5.4-5.4"/>',
  send: '<path d="M3.2 10h8.4M3.2 10 2.4 3.4 17.6 10 2.4 16.6z"/>',
  reply: '<path d="M8 4.4 3.2 9.2 8 14M3.4 9.2h7.4a5.6 5.6 0 0 1 5.6 5.6v1"/>',
  lock: '<rect x="4" y="8.6" width="12" height="8.6" rx="1.4"/><path d="M6.8 8.6V6.2a3.2 3.2 0 0 1 6.4 0v2.4"/>',
  shield: '<path d="M10 2.4 4 4.6v4.6c0 3.8 2.6 6.6 6 8.4 3.4-1.8 6-4.6 6-8.4V4.6z"/>',
  back: '<path d="M12.6 4.2 6.8 10l5.8 5.8"/>',
  info: '<circle cx="10" cy="10" r="7.4"/><path d="M10 9.2v4.6M10 6.4v.1"/>',
  task: '<rect x="3.4" y="3.4" width="13.2" height="13.2" rx="1.6"/><path d="m6.6 10.2 2.2 2.2 4.6-4.8"/>',
  megaphone: '<path d="M3.4 8.2v3.6h2.8l7.4 3.8V4.4L6.2 8.2zM6.2 11.8l1 4.4h2.2l-.8-3.6M15.8 8v4"/>',
  people: '<circle cx="7.4" cy="7" r="2.8"/><path d="M2.6 16.4a4.8 4.8 0 0 1 9.6 0M13 4.4a2.8 2.8 0 0 1 0 5.4M14.6 12a4.8 4.8 0 0 1 2.8 4.4"/>',
  tree: '<rect x="7.6" y="2.6" width="4.8" height="3.6" rx=".6"/><rect x="2.4" y="13.8" width="4.8" height="3.6" rx=".6"/><rect x="12.8" y="13.8" width="4.8" height="3.6" rx=".6"/><path d="M10 6.2v3.8M4.8 13.8V10h10.4v3.8"/>',
  chat: '<path d="M3.4 4.4h13.2v9.2H9.2l-3.8 3v-3h-2z"/>',
  day: '<rect x="3" y="4.2" width="14" height="12.6" rx="1.4"/><path d="M3 8.2h14M6.8 2.6v3.2M13.2 2.6v3.2"/>',
  board: '<rect x="2.8" y="3.4" width="5.6" height="13.2" rx="1"/><rect x="11.6" y="3.4" width="5.6" height="8.6" rx="1"/>',
  me: '<circle cx="10" cy="7" r="3.4"/><path d="M3.6 17.2a6.4 6.4 0 0 1 12.8 0"/>',
  plus: '<path d="M10 3.6v12.8M3.6 10h12.8"/>',
  more: '<circle cx="4.6" cy="10" r=".9"/><circle cx="10" cy="10" r=".9"/><circle cx="15.4" cy="10" r=".9"/>',
  file: '<path d="M5 2.6h6.6L15.4 6.4v11H5zM11.4 2.6v4h4"/>',
  arrowR: '<path d="M3.6 10h12M11.4 5.6 15.8 10l-4.4 4.4"/>',
  chevD: '<path d="m5 7.6 5 5 5-5"/>',
  chevR: '<path d="m7.6 5 5 5-5 5"/>',
  bell: '<path d="M5 13.6V9a5 5 0 0 1 10 0v4.6l1.4 1.8H3.6zM8.2 17.4a1.8 1.8 0 0 0 3.6 0"/>',
  filter: '<path d="M3 5h14M5.6 10h8.8M8.2 15h3.6"/>',
  blockedHand: '<circle cx="10" cy="10" r="7"/><path d="m5 5 10 10"/>',
};

function icon(name, size = 20, label = '') {
  const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"';
  return `<svg class="ico" ${a11y} width="${size}" height="${size}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name]}</svg>`;
}

/* Photo stand-in for the mock: a line drawing of the OAT stage with truss. */
function stagePhoto(w = 320, h = 200) {
  return `<svg class="photo" viewBox="0 0 320 200" width="${w}" height="${h}" role="img" aria-label="Photo: OAT stage with the left truss up">
    <rect width="320" height="200" class="ph-sky"/>
    <path d="M0 150 Q160 120 320 150 V200 H0z" class="ph-ground"/>
    <rect x="40" y="118" width="240" height="22" class="ph-deck"/>
    <g class="ph-truss" fill="none" stroke-width="2">
      <path d="M52 118V40h8v78M52 40l8 10M52 50l8 10M52 60l8 10M52 70l8 10M52 80l8 10M52 90l8 10M52 100l8 10"/>
      <path d="M52 40h120M52 48h120M60 40l8 8M76 40l8 8M92 40l8 8M108 40l8 8M124 40l8 8M140 40l8 8M156 40l8 8"/>
      <path d="M260 118V96M268 118V96" stroke-dasharray="4 4"/>
    </g>
    <g class="ph-people"><circle cx="150" cy="104" r="5"/><rect x="146" y="109" width="8" height="10"/><circle cx="200" cy="106" r="5"/><rect x="196" y="111" width="8" height="8"/></g>
  </svg>`;
}

/* Read ?screen=tree|chat&theme=light|dark, or the same as a hash: #chat-dark. */
function params() {
  const p = new URLSearchParams(location.search);
  const h = location.hash.slice(1).split('-');
  const screen = p.get('screen') ?? (h.includes('chat') ? 'chat' : 'tree');
  const theme = p.get('theme') ?? (h.includes('dark') ? 'dark' : h.includes('light') ? 'light' : null);
  return { screen: screen === 'chat' ? 'chat' : 'tree', theme };
}
addEventListener('hashchange', () => location.reload());

/** Draws "waits on" arrows between two elements inside `host`, re-drawn on resize. */
function drawDeps(host, svg, route) {
  const draw = () => {
    const box = host.getBoundingClientRect();
    svg.setAttribute('width', host.scrollWidth);
    svg.setAttribute('height', host.scrollHeight);
    let out = svg.querySelector('defs')?.outerHTML ?? '';
    for (const d of SAMPLE.deps) {
      const a = host.querySelector(`[data-node="${d.to}"]`);
      const b = host.querySelector(`[data-node="${d.from}"]`);
      if (!a || !b || !a.offsetParent || !b.offsetParent) continue;
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const rel = (r) => ({ l: r.left - box.left, r: r.right - box.left, t: r.top - box.top, b: r.bottom - box.top, cy: r.top - box.top + r.height / 2 });
      out += route(rel(ra), rel(rb), d);
    }
    svg.innerHTML = out;
  };
  draw();
  addEventListener('resize', draw);
  document.fonts?.ready.then(draw);
}

/** Chat apps open a group at the first unread message; scroll the mock there too. */
function openAtUnread(list, marker, fraction = 0.3) {
  const go = () => { list.scrollTop = marker.offsetTop - list.offsetTop - list.clientHeight * fraction; };
  go();
  document.fonts?.ready.then(go);
}
