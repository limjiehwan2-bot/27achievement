'use strict';
/* ============================================================
   올해의 성취 — 한 해의 목표를 세우고 경과를 기록하는 PWA
   데이터는 이 기기의 localStorage 에만 저장됩니다.
   ============================================================ */

const KEY = 'achievements.v1';
const YEAR_NOW = new Date().getFullYear();
const COLORS = ['#3182f6', '#ff8a1f', '#8b5cf6', '#03b26c', '#f04452', '#0fb5c4', '#e8548c', '#6b7684'];

/* ---------- 유틸 ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const parseD = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const fmtD = s => { if (!s) return ''; const d = parseD(s); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };
const fmtDY = s => { if (!s) return ''; const d = parseD(s); return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`; };
const daysBetween = (a, b) => Math.round((parseD(b) - parseD(a)) / 864e5);
const dday = s => { const n = daysBetween(todayStr(), s); return n === 0 ? 'D-DAY' : n > 0 ? `D-${n}` : `D+${-n}`; };
const fmtN = (n, f = 1) => Number(n).toLocaleString('ko-KR', { maximumFractionDigits: f });
const sum = (arr, f) => arr.reduce((a, x) => a + (f ? f(x) : x), 0);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const monthOf = s => parseD(s).getMonth();
const fmtKm = d => Math.abs(d - 21.0975) < 0.01 ? '21.0975' : Math.abs(d - 42.195) < 0.01 ? '42.195' : fmtN(d, 2);
const fmtTime = sec => { sec = Math.round(sec); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`; };
const fmtPace = (sec, km) => { if (!sec || !km) return '-'; const t = Math.round(sec / km); return `${Math.floor(t / 60)}'${pad(t % 60)}"`; };
const fmtMin = m => { const h = Math.floor(m / 60), r = Math.round(m % 60); return h ? (r ? `${h}시간 ${r}분` : `${h}시간`) : `${r}분`; };

/* ---------- 상태 ---------- */
let S = load();
function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && Array.isArray(d.goals)) return d; } catch (e) { /* 새로 시작 */ }
  return { v: 1, year: YEAR_NOW, goals: [], hideInstall: false };
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('저장 공간이 부족해요. 백업 후 정리해 주세요'); }
}
const getGoal = id => S.goals.find(g => g.id === id);
const yearGoals = () => S.goals.filter(g => g.year === S.year);
const photosOf = g => (g.photos = g.photos || []);
const photosSorted = g => [...photosOf(g)].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

/* ---------- 사진 저장소 (IndexedDB) ----------
   사진은 용량이 커서 localStorage 대신 IndexedDB 에 저장합니다.
   key: 사진 id (원본 압축본), `${id}:t` (썸네일) */
const DB = (() => {
  let p;
  const open = () => p || (p = new Promise((res, rej) => {
    const r = indexedDB.open('achv-photos', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('p');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = (mode, fn) => open().then(db => new Promise((res, rej) => {
    const t = db.transaction('p', mode), rq = fn(t.objectStore('p'));
    t.oncomplete = () => res(rq && rq.result);
    t.onerror = t.onabort = () => rej(t.error);
  }));
  return {
    put: (k, b) => tx('readwrite', s => s.put(b, k)),
    get: k => tx('readonly', s => s.get(k)),
    del: k => tx('readwrite', s => s.delete(k)),
    clear: () => tx('readwrite', s => s.clear()),
    all: () => open().then(db => new Promise(res => {
      const out = {}, t = db.transaction('p'), rq = t.objectStore('p').openCursor();
      rq.onsuccess = () => { const c = rq.result; if (c) { out[c.key] = c.value; c.continue(); } };
      t.oncomplete = () => res(out);
      t.onerror = () => res(out);
    })),
  };
})();
const urlCache = {};
function hydratePhotos(root = document) {
  root.querySelectorAll('img[data-photo]').forEach(async img => {
    const key = img.dataset.photo;
    if (!key) return;
    if (!urlCache[key]) urlCache[key] = DB.get(key).then(b => (b ? URL.createObjectURL(b) : '')).catch(() => '');
    const u = await urlCache[key];
    if (img.dataset.photo !== key) return;
    if (u) img.src = u; else { img.removeAttribute('src'); img.alt = '사진을 불러오지 못했어요'; }
  });
}
async function dropPhoto(id) {
  for (const k of [id, id + ':t']) {
    try { await DB.del(k); } catch (e) { /* 무시 */ }
    if (urlCache[k]) { urlCache[k].then(u => u && URL.revokeObjectURL(u)); delete urlCache[k]; }
  }
}
// 사진을 줄여서 JPEG 로 저장: 너무 큰 원본(수 MB)이 저장 공간을 잡아먹지 않도록 한다
async function shrinkImage(file, max, quality) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('decode')); i.src = url; });
    const r = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.naturalWidth * r); cv.height = Math.round(img.naturalHeight * r);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return await new Promise((res, rej) => cv.toBlob(b => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', quality));
  } finally { URL.revokeObjectURL(url); }
}

/* ---------- 목표 진행률 ---------- */
function prog(g) {
  if (g.forceDone) return 1;
  switch (g.type) {
    case 'books': return g.target > 0 ? Math.min(1, g.books.filter(b => b.finishedAt).length / g.target) : 0;
    case 'running': return g.races.length ? g.races.filter(r => r.done).length / g.races.length : 0;
    case 'cert': return g.steps.length ? g.steps.filter(s => s.done).length / g.steps.length : 0;
    case 'count': case 'body': return g.target > 0 ? Math.min(1, countNow(g) / g.target) : 0;
    case 'weight': {
      const span = g.start - g.target;
      if (!span) return 0;
      return clamp((g.start - weightNow(g)) / span, 0, 1);
    }
    case 'milestone': return g.items.length ? g.items.filter(i => i.done).length / g.items.length : 0;
  }
  return 0;
}
const countNow = g => sum(g.logs, l => l.amount);
const sortedLogs = (arr) => [...arr].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
function weightNow(g) { const l = sortedLogs(g.logs)[0]; return l ? l.value : g.start; }

function progSummary(g) {
  switch (g.type) {
    case 'books': return `${g.books.filter(b => b.finishedAt).length} / ${g.target}권 읽음`;
    case 'running': return `${g.races.filter(r => r.done).length} / ${g.races.length}개 대회 완주 · ${fmtN(sum(g.logs, l => l.dist))}km`;
    case 'cert': return `${g.steps.filter(s => s.done).length} / ${g.steps.length}단계 통과`;
    case 'count': return `${fmtN(countNow(g))} / ${fmtN(g.target)}${g.unit}`;
    case 'body': return `운동 ${fmtN(countNow(g))} / ${fmtN(g.target)}${g.unit}${photosOf(g).length ? ` · 사진 ${photosOf(g).length}장` : ''}`;
    case 'weight': return `${fmtN(weightNow(g))}${g.unit} → 목표 ${fmtN(g.target)}${g.unit}`;
    case 'milestone': return `${g.items.filter(i => i.done).length} / ${g.items.length}개 완료`;
  }
  return '';
}
function nextHint(g) {
  switch (g.type) {
    case 'books': {
      const r = g.books.filter(b => !b.finishedAt)[0];
      return r ? `📖 읽는 중 · ${esc(r.title)} (${r.cur}/${r.pages}쪽)` : '읽고 있는 책을 등록해 보세요';
    }
    case 'running': {
      const n = g.races.filter(r => !r.done).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))[0];
      return n ? `🏁 다음 대회 · ${esc(n.name)}${n.date ? ' ' + dday(n.date) : ''}` : '모든 대회를 완주했어요';
    }
    case 'cert': {
      const n = g.steps.find(s => !s.done);
      return n ? `📌 다음 단계 · ${esc(n.name)}${n.date ? ' ' + dday(n.date) : ''}` : '모든 단계를 통과했어요';
    }
    case 'count': case 'body': {
      const rem = Math.max(0, g.target - countNow(g));
      return `앞으로 ${fmtN(rem)}${g.unit} 남았어요`;
    }
    case 'weight': {
      const rem = Math.abs(weightNow(g) - g.target);
      return `목표까지 ${fmtN(rem)}${g.unit} 남았어요`;
    }
    case 'milestone': {
      const n = g.items.find(i => !i.done);
      return n ? `✅ 다음 · ${esc(n.text)}` : '모두 완료했어요';
    }
  }
  return '';
}

/* 달성 판정: 100% 가 되면 doneAt 을 기록하고 축하, 다시 내려가면 해제 */
let celebrateQ = [];
function commit(g) {
  if (g) {
    const p = prog(g);
    if (p >= 1 && !g.doneAt) { g.doneAt = todayStr(); celebrateQ.push(g.id); }
    else if (p < 1 && g.doneAt) g.doneAt = null;
  }
  save();
  render();
  if (celebrateQ.length) setTimeout(flushCelebrate, 380);
}

/* ---------- 템플릿 ---------- */
const DEFAULT_STEPS = ['필기 원서접수', '필기시험', '필기 합격 발표', '실기 원서접수', '실기시험', '최종 합격'];
const TEMPLATES = [
  { cat: '⭐ 대표 목표', list: [
    { emoji: '📚', title: '책 읽기', type: 'books', target: 24, color: 0, desc: '연간 권수 + 읽는 책 쪽수 관리 + 후기' },
    { emoji: '🏃', title: '달리기·마라톤', type: 'running', color: 1, desc: '상반기 하프, 하반기 풀마라톤 + 훈련 기록' },
    { emoji: '🛠️', title: '건설안전기사', type: 'cert', color: 2, desc: '필기·실기 단계와 공부 시간 기록' },
  ] },
  { cat: '💪 몸만들기 (사진으로 변화 기록)', list: [
    { emoji: '🍫', title: '복근 만들기', type: 'body', target: 100, unit: '회', step: 1, metric: { name: '허리둘레', unit: 'cm' }, color: 1, desc: '운동 횟수 + 허리둘레 + 변화 사진' },
    { emoji: '💪', title: '근육 키우기', type: 'body', target: 120, unit: '회', step: 1, metric: { name: '체중', unit: 'kg' }, color: 4, desc: '벌크업 · 근력운동 횟수와 체중 변화' },
    { emoji: '🔥', title: '체지방 감량', type: 'body', target: 100, unit: '회', step: 1, metric: { name: '체지방률', unit: '%' }, color: 4, desc: '다이어트 운동 + 체지방률 + 전후 사진' },
    { emoji: '📸', title: '바디프로필 도전', type: 'body', target: 80, unit: '회', step: 1, metric: { name: '체중', unit: 'kg' }, color: 6, desc: '촬영일까지 운동·체중·사진 기록' },
    { emoji: '🏠', title: '홈트레이닝', type: 'body', target: 150, unit: '회', step: 1, metric: null, color: 3, desc: '집에서 운동한 횟수와 변화 사진' },
    { emoji: '🧘‍♀️', title: '요가·유연성', type: 'body', target: 100, unit: '회', step: 1, metric: null, color: 2, desc: '스트레칭·요가 횟수와 자세 사진' },
    { emoji: '🧍', title: '자세 교정', type: 'body', target: 100, unit: '일', step: 1, metric: null, color: 5, desc: '거북목·굽은 어깨 교정, 자세 사진 비교' },
  ] },
  { cat: '자기계발', list: [
    { emoji: '🗣️', title: '영어 공부', type: 'count', target: 200, unit: '일', step: 1, color: 0, desc: '공부한 날 200일 채우기' },
    { emoji: '🎓', title: '온라인 강의 수강', type: 'count', target: 30, unit: '강', step: 1, color: 5, desc: '들은 강의 수 세기' },
    { emoji: '✍️', title: '글쓰기·블로그', type: 'count', target: 50, unit: '편', step: 1, color: 6, desc: '쓴 글 50편' },
    { emoji: '💻', title: '새로운 기술 배우기', type: 'milestone', color: 5, items: ['배울 기술 정하기', '입문 강의 끝내기', '작은 프로젝트 만들기', '결과물 공유하기'], desc: '단계별 체크리스트' },
  ] },
  { cat: '건강·운동', list: [
    { emoji: '🏋️', title: '운동하기', type: 'count', target: 150, unit: '회', step: 1, color: 3, desc: '주 3회, 연 150회' },
    { emoji: '⚖️', title: '체중 관리', type: 'weight', start: 75, target: 70, unit: 'kg', color: 5, desc: '시작 체중에서 목표 체중까지' },
    { emoji: '🚶', title: '걷기 챌린지', type: 'count', target: 1000, unit: 'km', step: 5, color: 3, desc: '걸은 거리 누적' },
    { emoji: '🥗', title: '금주·금연', type: 'count', target: 100, unit: '일', step: 1, color: 4, desc: '참아낸 날 세기' },
    { emoji: '🏥', title: '건강검진·치과', type: 'milestone', color: 4, items: ['건강검진 받기', '치과 스케일링', '독감 예방접종'], desc: '챙겨야 할 검진 체크' },
  ] },
  { cat: '재정', list: [
    { emoji: '💰', title: '저축하기', type: 'count', target: 1200, unit: '만원', step: 100, color: 1, desc: '목표 금액 모으기' },
    { emoji: '📈', title: '투자·재테크 공부', type: 'milestone', color: 0, items: ['경제·투자 책 읽기', '자산 현황 정리', '투자 원칙 세우기', '분기별 점검하기'], desc: '단계별 체크리스트' },
    { emoji: '🧾', title: '가계부 쓰기', type: 'count', target: 300, unit: '일', step: 1, color: 7, desc: '기록한 날 300일' },
  ] },
  { cat: '관계·여가', list: [
    { emoji: '✈️', title: '여행 가기', type: 'count', target: 4, unit: '회', step: 1, color: 5, desc: '떠난 여행 횟수' },
    { emoji: '👨‍👩‍👧', title: '가족과의 시간', type: 'count', target: 24, unit: '회', step: 1, color: 6, desc: '가족과 함께한 특별한 날' },
    { emoji: '🎬', title: '문화생활', type: 'count', target: 12, unit: '회', step: 1, color: 2, desc: '전시·공연·영화 감상' },
    { emoji: '🎸', title: '새로운 취미', type: 'milestone', color: 6, items: ['취미 정하기', '장비·수업 준비', '한 달 꾸준히 해보기', '작은 결과물 만들기'], desc: '입문부터 결과물까지' },
  ] },
  { cat: '마음·생활', list: [
    { emoji: '🧘', title: '명상·마음챙김', type: 'count', target: 100, unit: '일', step: 1, color: 3, desc: '명상한 날 100일' },
    { emoji: '📓', title: '감사일기', type: 'count', target: 200, unit: '일', step: 1, color: 1, desc: '매일 한 줄 감사' },
    { emoji: '🧹', title: '정리정돈', type: 'milestone', color: 7, items: ['옷장 정리', '서류·사진 정리', '중고로 비우기', '책상 미니멀하게'], desc: '집 안 정리 체크리스트' },
  ] },
];

// 직접 만들기에서 고를 수 있는 목표 유형
const CUSTOM_TYPES = [
  { type: 'count', label: '🔢 횟수 세기', desc: '운동 50회, 독서 모임 12번처럼 쌓아서 달성', defaults: { target: 10, unit: '회', step: 1 } },
  { type: 'milestone', label: '✅ 체크리스트', desc: '할 일을 하나씩 완료해서 달성', defaults: { items: [] } },
  { type: 'weight', label: '📉 수치 변화', desc: '체중·기록처럼 시작 값에서 목표 값까지', defaults: { start: '', target: '', unit: 'kg' } },
  { type: 'body', label: '📸 몸 변화 + 사진', desc: '운동 횟수·측정값·변화 사진을 함께 기록', defaults: { target: 100, unit: '회', step: 1, metric: null } },
];
const EMOJI_QUICK = ['🎯', '💪', '🍫', '📚', '🏃', '🧘', '💰', '✈️', '🎸', '🎨', '🌱', '🏆', '🍳', '🐶', '🧠', '✍️'];

function makeGoal(t, over = {}) {
  const g = { id: uid(), year: S.year, type: t.type, title: t.title, emoji: t.emoji, color: t.color ?? 0, created: todayStr(), doneAt: null, forceDone: false, photos: [] };
  switch (t.type) {
    case 'books': g.target = t.target || 12; g.books = []; break;
    case 'running':
      g.logs = [];
      g.races = [
        { id: uid(), name: '상반기 하프마라톤', dist: 21.0975, season: '상반기', date: '', goalSec: null, done: false },
        { id: uid(), name: '하반기 풀마라톤', dist: 42.195, season: '하반기', date: '', goalSec: null, done: false },
      ];
      break;
    case 'cert': g.steps = DEFAULT_STEPS.map(name => ({ id: uid(), name, date: '', done: false })); g.study = []; break;
    case 'count': g.target = t.target || 10; g.unit = t.unit || '회'; g.step = t.step || 1; g.logs = []; break;
    case 'body': g.target = t.target || 100; g.unit = t.unit || '회'; g.step = t.step || 1; g.logs = []; g.meas = []; g.metric = t.metric || null; break;
    case 'weight': g.start = t.start || 0; g.target = t.target || 0; g.unit = t.unit || ''; g.logs = []; break;
    case 'milestone': g.items = (t.items || []).map(text => ({ id: uid(), text, done: false })); break;
  }
  return Object.assign(g, over);
}

/* ---------- 폼 헬퍼 ---------- */
const F = (label, name, o = {}) => `<label class="field"><span>${label}</span><input name="${name}" type="${o.type || 'text'}" value="${esc(o.value ?? '')}"${o.ph ? ` placeholder="${esc(o.ph)}"` : ''}${o.req ? ' required' : ''}${o.min != null ? ` min="${o.min}"` : ''}${o.max != null ? ` max="${o.max}"` : ''}${o.step ? ` step="${o.step}"` : ''}${o.im ? ` inputmode="${o.im}"` : ''}${o.len ? ` maxlength="${o.len}"` : ''}></label>`;
const NUM = (label, name, o = {}) => F(label, name, { type: 'number', im: 'decimal', step: 'any', ...o });
const TA = (label, name, o = {}) => `<label class="field"><span>${label}</span><textarea name="${name}"${o.ph ? ` placeholder="${esc(o.ph)}"` : ''}${o.rows ? ` rows="${o.rows}"` : ''}>${esc(o.value ?? '')}</textarea></label>`;
const SEL = (label, name, opts, val) => `<label class="field"><span>${label}</span><select name="${name}">${opts.map(o => `<option${o === val ? ' selected' : ''}>${o}</option>`).join('')}</select></label>`;
function TF(label, n, sec, parts = 3) {
  const h = sec != null ? Math.floor(sec / 3600) : '', m = sec != null ? Math.floor(sec % 3600 / 60) : '', s = sec != null ? Math.round(sec % 60) : '';
  const i = (k, v, ph, max) => `<label class="field" style="margin:0"><input name="${n}_${k}" type="number" inputmode="numeric" min="0"${max ? ` max="${max}"` : ''} placeholder="${ph}" value="${v}"></label>`;
  return `<div class="field"><span>${label}</span><div class="field-row">${i('h', h, '시간')}${i('m', m, '분', 59)}${parts === 3 ? i('s', s, '초', 59) : ''}</div></div>`;
}
function readTime(d, n) {
  if (['h', 'm', 's'].every(k => d[`${n}_${k}`] === undefined || d[`${n}_${k}`] === '')) return null;
  return (+d[`${n}_h`] || 0) * 3600 + (+d[`${n}_m`] || 0) * 60 + (+d[`${n}_s`] || 0);
}
const swatches = cur => `<div class="field"><span>색상</span><div class="swatches">${COLORS.map((c, i) => `<button type="button" data-color="${i}" class="${i === cur ? 'on' : ''}" style="background:${c}" aria-label="색상 ${i + 1}"></button>`).join('')}</div><input type="hidden" name="color" value="${cur}"></div>`;

/* ---------- 바텀시트 ---------- */
let sheetSeq = 0, sheetCloseTimer = null;
function openSheet({ title, body, submit = '저장', onSubmit, onMount, extra = '', danger = false }) {
  const root = $('#overlay');
  const mine = ++sheetSeq;
  clearTimeout(sheetCloseTimer);
  root.innerHTML = `<div class="dim" data-act="sheet-close"></div>
    <form class="sheet" autocomplete="off" role="dialog" aria-modal="true" aria-label="${esc(title)}" novalidate>
      <div class="grab"></div>
      <div class="sheet-head"><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-act="sheet-close" aria-label="닫기">✕</button></div>
      <div class="sheet-body">${body}</div>
      ${submit || extra ? `<div class="sheet-foot">${extra}${submit ? `<button class="btn lg ${danger ? 'danger' : 'primary'}" type="submit">${submit}</button>` : ''}</div>` : ''}
    </form>`;
  const form = $('.sheet', root);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const bad = form.querySelector(':invalid');
    if (bad) { bad.focus(); toast('입력값을 확인해 주세요'); return; }
    const data = Object.fromEntries(new FormData(form));
    const r = onSubmit ? onSubmit(data, form) : undefined;
    if (r !== false && sheetSeq === mine) closeSheet();
  });
  form.querySelectorAll('[data-color]').forEach(b => b.addEventListener('click', () => {
    form.querySelectorAll('[data-color]').forEach(x => x.classList.toggle('on', x === b));
    form.elements.color.value = b.dataset.color;
  }));
  document.body.classList.add('lock');
  void form.offsetHeight; // 시트가 아래에서 올라오는 애니메이션을 위해 리플로우
  root.classList.add('open');
  fitOverlay();
  if (onMount) onMount(form);
  hydratePhotos(form);
  return form;
}
function closeSheet() {
  const root = $('#overlay');
  root.classList.remove('open');
  document.body.classList.remove('lock');
  sheetCloseTimer = setTimeout(() => { if (!root.classList.contains('open')) root.innerHTML = ''; }, 380);
}
function confirmBox(title, msg, okLabel, onOk) {
  openSheet({ title, body: `<p class="sheet-msg">${esc(msg)}</p>`, submit: okLabel, danger: true, onSubmit: () => { onOk(); } });
}
function menuSheet(title, items) {
  openSheet({
    title, submit: null,
    body: `<div class="menu-list">${items.map((it, i) => `<button type="button" data-mi="${i}" class="${it.danger ? 'danger' : ''}"><span>${it.icon || ''}</span>${esc(it.label)}</button>`).join('')}</div>`,
    onMount: f => f.querySelectorAll('[data-mi]').forEach(b => b.addEventListener('click', () => { closeSheet(); items[+b.dataset.mi].fn(); })),
  });
}
// iOS 키보드가 올라와도 시트가 가려지지 않도록 보이는 영역에 맞춘다
function fitOverlay() {
  const vv = window.visualViewport, o = $('#overlay');
  if (!vv) return;
  o.style.top = vv.offsetTop + 'px';
  o.style.height = vv.height + 'px';
  o.style.bottom = 'auto';
}
if (window.visualViewport) { visualViewport.addEventListener('resize', fitOverlay); visualViewport.addEventListener('scroll', fitOverlay); }

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------- 축하 ---------- */
function flushCelebrate() {
  if (!celebrateQ.length || $('#celebrate').classList.contains('open')) return;
  const g = getGoal(celebrateQ.shift());
  if (!g) return flushCelebrate();
  const el = $('#celebrate');
  el.innerHTML = `<div class="cel-card" role="alertdialog" aria-label="목표 달성">
    <div class="big">🏆</div><h2>목표 달성!</h2>
    <div class="g">${esc(g.emoji)} ${esc(g.title)}</div>
    <p>${S.year}년의 목표를 해냈어요.<br>꾸준히 쌓아온 시간이 빛나는 순간이에요.</p>
    <button class="btn gold lg" data-act="cel-close">멋져요!</button></div>`;
  el.classList.add('open');
  confetti();
}
function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = $('#confetti'), ctx = cv.getContext('2d'), dpr = window.devicePixelRatio || 1;
  const W = innerWidth, H = innerHeight;
  cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cols = ['#3182f6', '#ffd54a', '#ff8a1f', '#03b26c', '#f04452', '#8b5cf6', '#ffffff'];
  const ps = Array.from({ length: 160 }, () => ({
    x: W / 2 + (Math.random() - .5) * 60, y: H * .42, vx: (Math.random() - .5) * 16, vy: -Math.random() * 17 - 4,
    s: Math.random() * 8 + 5, r: Math.random() * 6, vr: (Math.random() - .5) * .45, c: cols[Math.floor(Math.random() * cols.length)],
  }));
  let t = 0;
  (function frame() {
    ctx.clearRect(0, 0, W, H);
    ps.forEach(p => {
      p.vy += .42; p.vx *= .992; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    });
    if (++t < 170) requestAnimationFrame(frame); else ctx.clearRect(0, 0, W, H);
  })();
}

/* ---------- 공통 렌더 조각 ---------- */
const bubble = (g, big) => `<span class="bubble ${big ? 'lg' : ''}" style="background:${rgba(COLORS[g.color % COLORS.length], .14)}">${esc(g.emoji)}</span>`;
function monthsLeft() { return S.year === YEAR_NOW ? 12 - new Date().getMonth() : null; }
function yearElapsed() {
  if (S.year < YEAR_NOW) return 1;
  if (S.year > YEAR_NOW) return 0;
  const n = new Date(); return (n - new Date(S.year, 0, 1)) / (new Date(S.year + 1, 0, 1) - new Date(S.year, 0, 1));
}
function dayOfYear() { const n = new Date(); return Math.floor((n - new Date(n.getFullYear(), 0, 0)) / 864e5); }
const daysInYear = () => ((S.year % 4 === 0 && S.year % 100 !== 0) || S.year % 400 === 0) ? 366 : 365;

function hero(g, main, sub) {
  const pct = Math.round(prog(g) * 100);
  return `<section class="hero ${g.doneAt ? 'achieved' : ''}">
    <div class="hero-top">${bubble(g, true)}${g.doneAt ? '<span class="badge-done">🏆 목표 달성</span>' : `<span class="chip blue">${g.year}년 목표</span>`}</div>
    <div class="hero-main">${main}</div><div class="hero-sub">${sub}</div>
    <div class="bar lg"><i style="width:${pct}%"></i></div>
    <div class="hero-foot"><span>${g.doneAt ? fmtD(g.doneAt) + ' 달성 🎉' : '진행률'}</span><span>${pct}%</span></div>
  </section>`;
}
const stat = (label, val, unit = '') => `<div class="stat"><span>${label}</span><b>${val}${unit ? `<small>${unit}</small>` : ''}</b></div>`;
function monthChart(vals, title, sub = '') {
  const max = Math.max(...vals, 0), cm = S.year === YEAR_NOW ? new Date().getMonth() : -1;
  return `<div class="card"><div class="chart-title"><b>${title}</b><small>${sub}</small></div><div class="chart">${vals.map((v, i) =>
    `<div class="col ${v > 0 ? 'has' : ''} ${i === cm ? 'cur' : ''}"><em>${v > 0 ? fmtN(v) : ''}</em><i style="height:${max ? Math.max(4, v / max * 62) : 4}px"></i><span>${i + 1}</span></div>`).join('')}</div></div>`;
}
const section = (title, right = '') => `<div class="section-title"><span>${title}</span>${right}</div>`;

/* ---------- 홈 ---------- */
function goalCard(g) {
  const pct = Math.round(prog(g) * 100);
  return `<button class="goal-card ${g.doneAt ? 'achieved' : ''}" data-act="open" data-id="${g.id}">
    <div class="gc-top">${bubble(g)}
      <div class="gc-title"><b>${esc(g.title)}</b><small>${esc(progSummary(g))}</small></div>
      ${g.doneAt ? '<span class="badge-done">🏆 달성</span>' : `<span class="pct">${pct}%</span>`}</div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <div class="gc-foot">${g.doneAt ? `${fmtD(g.doneAt)}에 달성했어요 🎉` : nextHint(g)}</div>
  </button>`;
}
let homeFilter = 'all';
function viewHome() {
  const gs = yearGoals(), done = gs.filter(g => g.doneAt).length;
  const avg = gs.length ? sum(gs, prog) / gs.length : 0, el = yearElapsed();
  const apct = Math.round(avg * 100), R = 40, C = 2 * Math.PI * R;
  const msg = !gs.length ? '' : done === gs.length ? '모든 목표를 달성했어요! 🎉' : avg >= el - 0.02 ? '올해 흐름보다 앞서가고 있어요 👏' : '조금만 속도를 내볼까요? 💪';
  const shown = gs.filter(g => homeFilter === 'all' || (homeFilter === 'done' ? g.doneAt : !g.doneAt));
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const showInstall = !standalone && /iphone|ipad|ipod/i.test(navigator.userAgent) && !S.hideInstall;
  return `<main class="page">
    <div class="topbar"><span></span>
      <div class="year-nav"><button class="icon-btn" data-act="year" data-d="-1" aria-label="이전 해">‹</button><span class="y">${S.year}년</span><button class="icon-btn" data-act="year" data-d="1" aria-label="다음 해">›</button></div>
      <span style="width:40px"></span></div>
    ${gs.length
      ? `<h1 class="headline">${gs.length}개 목표 중<br><em>${done}개</em>를 달성했어요</h1>`
      : `<h1 class="headline">${S.year}년 목표를<br><em>세워볼까요?</em></h1>`}
    <p class="subline">${S.year === YEAR_NOW ? `올해가 ${Math.round(el * 100)}% 지났어요` : S.year < YEAR_NOW ? '지난 한 해의 기록이에요' : '다가올 한 해를 준비해요'}</p>
    ${showInstall ? `<div class="card banner"><span class="ico">📲</span><div><b>홈 화면에 추가해 보세요</b><p>Safari 공유 버튼 → "홈 화면에 추가"를 누르면 앱처럼 쓸 수 있어요.</p></div><button class="x" data-act="hide-install" aria-label="닫기">✕</button></div>` : ''}
    ${gs.length ? `<div class="card">
      <div class="summary">
        <div class="ring"><svg width="92" height="92" viewBox="0 0 92 92"><circle cx="46" cy="46" r="${R}" fill="none" stroke="var(--track)" stroke-width="9"/><circle cx="46" cy="46" r="${R}" fill="none" stroke="${done === gs.length ? '#ffb020' : 'var(--blue)'}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - avg)}" style="transition:stroke-dashoffset .6s"/></svg><div class="num">${apct}<small>%</small></div></div>
        <div class="txt"><b>전체 달성률</b><p>${msg}</p></div>
      </div>
      ${S.year === YEAR_NOW ? `<div class="elapsed"><div class="row"><span>올해 경과</span><span>${Math.round(el * 100)}%</span></div><div class="bar"><i style="width:${el * 100}%;background:var(--text3)"></i></div></div>` : ''}
    </div>
    <div class="chips" role="tablist">${[['all', '전체', gs.length], ['ing', '진행중', gs.length - done], ['done', '달성', done]].map(([k, l, n]) =>
      `<button class="chip-btn ${homeFilter === k ? 'on' : ''}" data-act="filter" data-k="${k}">${l} ${n}</button>`).join('')}</div>` : ''}
    ${shown.map(goalCard).join('')}
    ${!gs.length ? `<div class="card empty-goal"><div class="big">🎯</div><b>아직 등록한 목표가 없어요</b><p>책 읽기, 달리기, 자격증처럼<br>올해 이루고 싶은 것을 추가해 보세요.</p>
      <button class="btn primary lg" data-act="seed">대표 목표 3개 한 번에 시작하기</button>
      <p style="font-size:13px">📚 책 읽기 · 🏃 달리기 · 🛠️ 건설안전기사</p></div>` : ''}
    ${gs.length && !shown.length ? `<div class="card empty-goal"><p>${homeFilter === 'done' ? '아직 달성한 목표가 없어요. 첫 트로피를 향해!' : '진행 중인 목표가 없어요'}</p></div>` : ''}
    <button class="fab" data-act="add-goal"><span class="plus">+</span>목표 추가</button>
  </main>`;
}

/* ---------- 달성 탭 ---------- */
function viewDone() {
  const gs = yearGoals(), won = gs.filter(g => g.doneAt).sort((a, b) => b.doneAt.localeCompare(a.doneAt));
  const wins = [];
  gs.forEach(g => {
    if (g.type === 'books') g.books.filter(b => b.finishedAt).forEach(b => wins.push({ d: b.finishedAt, e: '📖', t: `${b.title} 완독`, s: `${g.title}${b.rating ? ' · ' + '★'.repeat(b.rating) : ''}` }));
    if (g.type === 'running') g.races.filter(r => r.done).forEach(r => wins.push({ d: r.doneDate || r.date || g.created, e: '🏅', t: `${r.name} 완주`, s: `${fmtKm(r.dist)}km · 기록 ${fmtTime(r.recordSec)}` }));
    if (g.type === 'cert') g.steps.filter(s => s.done).forEach(s => wins.push({ d: s.doneDate || g.created, e: '✅', t: `${g.title} · ${s.name}`, s: '단계 통과' }));
  });
  wins.sort((a, b) => b.d.localeCompare(a.d));
  return `<main class="page">
    <div class="topbar"><span></span><div class="year-nav"><button class="icon-btn" data-act="year" data-d="-1" aria-label="이전 해">‹</button><span class="y">${S.year}년</span><button class="icon-btn" data-act="year" data-d="1" aria-label="다음 해">›</button></div><span style="width:40px"></span></div>
    <div class="trophy-hero ${won.length ? '' : 'empty'}">
      <div class="big">🏆</div>
      <h2>${won.length ? `${won.length}개의 목표를 달성했어요` : '아직 트로피가 없어요'}</h2>
      <p>${won.length ? '해낸 만큼 단단해졌어요. 정말 잘하고 있어요!' : '목표를 100% 채우면 이곳에 황금 트로피가 쌓여요.'}</p>
    </div>
    ${won.length ? `<div class="trophy-grid">${won.map(g => `<button class="trophy achieved" data-act="open" data-id="${g.id}">
      <span class="crown">👑</span><span class="e">${esc(g.emoji)}</span><b>${esc(g.title)}</b><small>${fmtDY(g.doneAt)} 달성</small></button>`).join('')}</div>` : ''}
    ${wins.length ? `${section('작은 성취들', `<small>${wins.length}개</small>`)}<div class="list small-wins">${wins.slice(0, 40).map(w => `<div class="row-item"><span class="e">${w.e}</span><div class="grow"><b>${esc(w.t)}</b><small>${esc(w.s)}</small></div><span class="right">${fmtD(w.d)}</span></div>`).join('')}</div>` : ''}
  </main>`;
}

/* ---------- 설정 ---------- */
function viewSettings() {
  const n = S.goals.length;
  return `<main class="page">
    <div class="topbar"><span></span><span></span><span></span></div>
    <h1 class="headline">설정</h1>
    <div class="set-title">데이터 백업</div>
    <div class="set-group">
      <button class="row-item" data-act="export"><span>📤</span><div class="grow"><b>백업 파일 내보내기</b><small>사진 포함 · 파일 앱·메일 등으로 저장</small></div><span class="chev">›</span></button>
      <button class="row-item" data-act="copy"><span>📋</span><div class="grow"><b>백업 내용 복사</b><small>사진 제외 · 메모 앱 등에 붙여넣어 보관</small></div><span class="chev">›</span></button>
      <button class="row-item" data-act="import"><span>📥</span><div class="grow"><b>백업 가져오기</b><small>파일 또는 복사한 내용으로 복원</small></div><span class="chev">›</span></button>
    </div>
    <p class="note">데이터와 사진은 이 기기 안에만 저장돼요. 기기를 바꾸거나 앱을 삭제하기 전에 꼭 백업해 두세요. 사진까지 옮기려면 "백업 파일 내보내기"를 사용하세요. (현재 목표 ${n}개 · 사진 ${sum(S.goals, g => photosOf(g).length)}장)</p>
    <div class="set-title">홈 화면에 추가</div>
    <div class="card"><p style="font-size:15px;line-height:1.7">① iPhone <b>Safari</b>로 이 페이지를 열어요<br>② 하단 <b>공유 버튼(□↑)</b>을 눌러요<br>③ <b>"홈 화면에 추가"</b>를 선택해요<br>④ 이제 앱처럼 전체 화면, 오프라인에서도 쓸 수 있어요</p></div>
    <div class="set-title">기타</div>
    <div class="set-group"><button class="row-item" data-act="reset"><span>🗑️</span><div class="grow"><b style="color:var(--red)">모든 데이터 지우기</b></div></button></div>
    <p class="note" style="text-align:center;padding-top:8px">올해의 성취 · v1.0</p>
  </main>`;
}

/* ============================================================
   목표 상세
   ============================================================ */
function topbar(g) {
  return `<div class="topbar"><button class="icon-btn" data-act="back" aria-label="뒤로">‹</button><span></span><button class="icon-btn" data-act="goal-menu" data-id="${g.id}" aria-label="더보기">⋯</button></div>
    <h1 class="detail-title">${esc(g.title)}</h1>`;
}
function viewDetail(g) {
  let body = '';
  switch (g.type) {
    case 'books': body = detailBooks(g); break;
    case 'running': body = detailRunning(g); break;
    case 'cert': body = detailCert(g); break;
    case 'count': body = detailCount(g); break;
    case 'weight': body = detailWeight(g); break;
    case 'milestone': body = detailMilestone(g); break;
    case 'body': body = detailBody(g); break;
  }
  // 몸 변화 목표는 사진이 본문 중간에 들어가고, 나머지 목표는 맨 아래에 선택 사항으로 붙는다
  if (g.type !== 'body') body += photoSection(g, true);
  return `<main class="page no-tab">${topbar(g)}${body}</main>`;
}

/* ----- 책 읽기 ----- */
const stars = n => '★'.repeat(n) + '☆'.repeat(5 - n);
function detailBooks(g) {
  const done = g.books.filter(b => b.finishedAt).sort((a, b) => b.finishedAt.localeCompare(a.finishedAt));
  const reading = g.books.filter(b => !b.finishedAt);
  const n = done.length, remain = Math.max(0, g.target - n), ml = monthsLeft();
  const pages = sum(done, b => b.pages) + sum(reading, b => b.cur);
  const perMonth = remain === 0 ? '달성!' : ml ? fmtN(remain / ml) : '-';
  const mv = Array(12).fill(0); done.forEach(b => mv[monthOf(b.finishedAt)]++);
  return `${hero(g, `${n}<small>/ ${g.target}권</small>`, remain ? `${remain}권만 더 읽으면 목표 달성이에요` : '올해 독서 목표를 모두 채웠어요!')}
    <div class="stats">${stat('남은 권수', remain, '권')}${stat('월 필요', perMonth, remain && ml ? '권' : '')}${stat('읽은 쪽수', fmtN(pages), '쪽')}</div>
    ${monthChart(mv, '월별 완독', '단위: 권')}
    ${section('읽는 중', `<button class="link-btn" data-act="book-add" data-id="${g.id}">+ 책 등록</button>`)}
    ${reading.length ? reading.map(b => {
      const p = b.pages ? Math.round(b.cur / b.pages * 100) : 0;
      return `<div class="card item"><div class="t"><div class="grow"><b>${esc(b.title)}</b><small>${esc(b.author || '저자 미입력')} · 총 ${fmtN(b.pages)}쪽</small></div><button class="icon-btn" style="margin:-8px -8px 0 0" data-act="book-edit" data-id="${g.id}" data-b="${b.id}" aria-label="책 정보 수정">⋯</button></div>
        <div class="bar"><i style="width:${p}%"></i></div>
        <div class="meta"><span>${fmtN(b.cur)} / ${fmtN(b.pages)}쪽</span><span>${p}%</span></div>
        <div class="actions"><button class="btn weak flex1" data-act="book-page" data-id="${g.id}" data-b="${b.id}">📖 읽은 쪽수 입력</button><button class="btn flex1" data-act="book-finish" data-id="${g.id}" data-b="${b.id}">완독</button></div></div>`;
    }).join('') : `<div class="card empty-goal" style="padding:28px 20px"><p>지금 읽고 있는 책을 등록해 보세요</p><button class="btn weak" data-act="book-add" data-id="${g.id}">+ 책 등록하기</button></div>`}
    ${done.length ? `${section('다 읽은 책', `<small>${done.length}권</small>`)}${done.map(b => `<div class="card item done-item"><div class="t"><div class="grow"><b>${esc(b.title)}</b><small>${esc(b.author || '저자 미입력')} · ${fmtN(b.pages)}쪽 · ${fmtD(b.finishedAt)} 완독</small></div><button class="icon-btn" style="margin:-8px -8px 0 0" data-act="book-edit" data-id="${g.id}" data-b="${b.id}" aria-label="책 정보 수정">⋯</button></div>
      <div style="margin-top:8px" class="stars-view">${b.rating ? stars(b.rating) : ''}</div>
      ${b.review ? `<div class="review">${esc(b.review)}</div>` : ''}
      <div class="actions"><button class="btn weak flex1" data-act="book-review" data-id="${g.id}" data-b="${b.id}">${b.review ? '후기 수정' : '✍️ 후기 쓰기'}</button></div></div>`).join('')}` : ''}`;
}
function bookSheet(gid, bid) {
  const g = getGoal(gid), b = bid ? g.books.find(x => x.id === bid) : null;
  openSheet({
    title: b ? '책 정보 수정' : '읽는 책 등록',
    body: F('제목', 'title', { value: b?.title, req: 1, ph: '예) 불편한 편의점', len: 80 }) + F('저자', 'author', { value: b?.author, ph: '선택', len: 40 })
      + NUM('전체 페이지수', 'pages', { value: b?.pages, req: 1, min: 1, im: 'numeric', ph: '예) 320' })
      + (b ? '' : `<div class="field-row">${NUM('지금까지 읽은 쪽', 'cur', { value: '', min: 0, im: 'numeric', ph: '0' })}${F('이미 다 읽었다면 완독일', 'fin', { type: 'date' })}</div>`),
    extra: b ? '<button type="button" class="btn lg danger sub" data-del>삭제</button>' : '',
    onMount: f => f.querySelector('[data-del]')?.addEventListener('click', () => confirmBox('책 삭제', `"${b.title}"을(를) 삭제할까요?`, '삭제', () => { g.books = g.books.filter(x => x.id !== bid); commit(g); })),
    onSubmit: d => {
      const pages = Math.round(+d.pages);
      if (!d.title.trim() || !(pages > 0)) { toast('제목과 페이지수를 입력해 주세요'); return false; }
      if (b) { b.title = d.title.trim(); b.author = d.author.trim(); b.pages = pages; b.cur = Math.min(b.cur, pages); commit(g); return; }
      const nb = { id: uid(), title: d.title.trim(), author: d.author.trim(), pages, cur: clamp(Math.round(+d.cur || 0), 0, pages), startedAt: todayStr(), finishedAt: null, rating: 0, review: '' };
      if (d.fin) { nb.finishedAt = d.fin; nb.cur = pages; }
      g.books.push(nb); commit(g);
    },
  });
}
function pageSheet(gid, bid) {
  const g = getGoal(gid), b = g.books.find(x => x.id === bid);
  openSheet({
    title: '읽은 쪽수 입력',
    body: `<p class="sheet-msg" style="padding-bottom:0"><b>${esc(b.title)}</b><br><span style="color:var(--text3);font-size:14px">전체 ${fmtN(b.pages)}쪽 · 지금 ${fmtN(b.cur)}쪽까지 읽었어요</span></p>`
      + NUM('현재 읽은 쪽수', 'cur', { value: b.cur, req: 1, min: 0, max: b.pages, im: 'numeric' })
      + `<div class="pick" style="margin-top:12px">${[10, 30, 50, 100].map(n => `<button type="button" data-add="${n}">+${n}쪽</button>`).join('')}<button type="button" data-add="max">끝까지</button></div>`,
    submit: '저장',
    onMount: f => f.querySelectorAll('[data-add]').forEach(btn => btn.addEventListener('click', () => {
      const v = btn.dataset.add === 'max' ? b.pages : Math.min(b.pages, (+f.elements.cur.value || 0) + +btn.dataset.add);
      f.elements.cur.value = v;
    })),
    onSubmit: d => {
      const v = Math.round(+d.cur);
      if (isNaN(v) || v < 0) { toast('쪽수를 확인해 주세요'); return false; }
      b.cur = Math.min(b.pages, v);
      b.upd = todayStr();
      if (b.cur >= b.pages) { finishBook(g, b); return; }
      commit(g); toast('저장했어요');
    },
  });
}
function finishBook(g, b) {
  b.cur = b.pages; b.finishedAt = todayStr();
  commit(g);
  reviewSheet(g.id, b.id, true);
}
function reviewSheet(gid, bid, fresh) {
  const g = getGoal(gid), b = g.books.find(x => x.id === bid);
  openSheet({
    title: fresh ? '🎉 완독을 축하해요!' : '독서 후기',
    body: `<p class="sheet-msg" style="padding-bottom:0"><b>${esc(b.title)}</b></p>
      <div class="field"><span>별점</span><div class="stars">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-star="${i}" class="${i <= b.rating ? 'on' : ''}" aria-label="${i}점">★</button>`).join('')}</div><input type="hidden" name="rating" value="${b.rating || 0}"></div>
      ${TA('한줄 후기', 'review', { value: b.review, ph: '인상 깊었던 점, 배운 점을 간단히 남겨 보세요', rows: 4 })}`,
    submit: '후기 저장',
    extra: fresh ? '<button type="button" class="btn lg sub" data-skip>나중에</button>' : '',
    onMount: f => {
      f.querySelector('[data-skip]')?.addEventListener('click', closeSheet);
      f.querySelectorAll('[data-star]').forEach(s => s.addEventListener('click', () => {
        const v = +s.dataset.star; f.elements.rating.value = v;
        f.querySelectorAll('[data-star]').forEach(x => x.classList.toggle('on', +x.dataset.star <= v));
      }));
    },
    onSubmit: d => { b.rating = +d.rating || 0; b.review = d.review.trim(); commit(g); toast('후기를 저장했어요'); },
  });
}

/* ----- 달리기 ----- */
const SEASONS = ['상반기', '하반기'];
function detailRunning(g) {
  const km = sum(g.logs, l => l.dist), timed = g.logs.filter(l => l.sec), tsec = sum(timed, l => l.sec), tkm = sum(timed, l => l.dist);
  const done = g.races.filter(r => r.done).length;
  const rkey = r => r.date || `${g.year}-${r.season === '하반기' ? '09' : '03'}-15`;
  const races = [...g.races].sort((a, b) => rkey(a).localeCompare(rkey(b)));
  const mv = Array(12).fill(0); g.logs.forEach(l => { mv[monthOf(l.date)] += l.dist; });
  const logs = sortedLogs(g.logs);
  return `${hero(g, `${done}<small>/ ${g.races.length}개 대회</small>`, done === g.races.length && g.races.length ? '올해 대회를 모두 완주했어요!' : '대회를 완주하면 목표가 채워져요')}
    <div class="stats">${stat('훈련 누적', fmtN(km), 'km')}${stat('러닝 횟수', g.logs.length, '회')}${stat('평균 페이스', fmtPace(tsec, tkm), tsec ? '/km' : '')}</div>
    ${monthChart(mv.map(v => Math.round(v * 10) / 10), '월별 훈련 거리', '단위: km')}
    ${section('대회 목표', `<button class="link-btn" data-act="race-add" data-id="${g.id}">+ 대회 추가</button>`)}
    ${races.length ? races.map(r => `<div class="card item ${r.done ? 'done-item' : ''}">
      <div class="t"><div class="grow"><div style="display:flex;gap:6px;margin-bottom:6px"><span class="chip">${r.season || '대회'}</span>${r.done ? '<span class="chip gold">🏅 완주</span>' : r.date ? `<span class="chip blue">${dday(r.date)}</span>` : '<span class="chip">날짜 미정</span>'}</div>
        <b>${esc(r.name)}</b><small>${fmtKm(r.dist)}km${r.date ? ' · ' + fmtDY(r.date) : ''}${r.goalSec ? ' · 목표 ' + fmtTime(r.goalSec) : ''}</small></div>
        <button class="icon-btn" style="margin:-8px -8px 0 0" data-act="race-edit" data-id="${g.id}" data-r="${r.id}" aria-label="대회 수정">⋯</button></div>
      ${r.done ? `<div class="record"><span>완주 기록</span><b>${fmtTime(r.recordSec)}</b><small>페이스 ${fmtPace(r.recordSec, r.dist)}/km${r.goalSec ? (r.recordSec <= r.goalSec ? ' · 목표 달성 ✨' : '') : ''}</small></div>${r.memo ? `<div class="review">${esc(r.memo)}</div>` : ''}` : ''}
      <div class="actions"><button class="btn ${r.done ? '' : 'primary'} flex1" data-act="race-record" data-id="${g.id}" data-r="${r.id}">${r.done ? '기록 수정' : '🏁 완주 기록 입력'}</button></div></div>`).join('')
      : `<div class="card empty-goal" style="padding:28px 20px"><p>도전할 대회를 추가해 보세요</p></div>`}
    ${section('훈련 기록', `<button class="link-btn" data-act="log-add" data-k="run" data-id="${g.id}">+ 기록 추가</button>`)}
    ${logs.length ? `<div class="list">${logs.slice(0, 30).map(l => `<button class="row-item" data-act="log-edit" data-k="run" data-id="${g.id}" data-l="${l.id}"><div class="grow"><b>${fmtN(l.dist, 2)}km${l.sec ? ` · ${fmtTime(l.sec)}` : ''}</b><small>${fmtD(l.date)}${l.sec ? ` · 페이스 ${fmtPace(l.sec, l.dist)}/km` : ''}${l.memo ? ' · ' + esc(l.memo) : ''}</small></div><span class="chev">›</span></button>`).join('')}</div>` : `<div class="card empty-goal" style="padding:28px 20px"><p>오늘 달린 거리를 기록해 보세요</p><button class="btn weak" data-act="log-add" data-k="run" data-id="${g.id}">+ 첫 기록 남기기</button></div>`}`;
}
function raceSheet(gid, rid) {
  const g = getGoal(gid), r = rid ? g.races.find(x => x.id === rid) : null;
  const presets = [['5K', 5], ['10K', 10], ['하프', 21.0975], ['풀', 42.195]];
  openSheet({
    title: r ? '대회 수정' : '대회 추가',
    body: F('대회명', 'name', { value: r?.name, req: 1, ph: '예) 서울마라톤', len: 50 })
      + `<div class="field"><span>종목</span><div class="pick">${presets.map(([l, v]) => `<button type="button" data-d="${v}">${l}</button>`).join('')}</div></div>`
      + `<div class="field-row">${NUM('거리 (km)', 'dist', { value: r?.dist ?? '', req: 1, min: 0.1, ph: '21.0975' })}${SEL('시기', 'season', SEASONS, r?.season || '상반기')}</div>`
      + F('대회 날짜', 'date', { type: 'date', value: r?.date }) + TF('목표 기록 (선택)', 'goal', r?.goalSec ?? null),
    extra: r ? '<button type="button" class="btn lg danger sub" data-del>삭제</button>' : '',
    onMount: f => {
      f.querySelector('[data-del]')?.addEventListener('click', () => confirmBox('대회 삭제', `"${r.name}"을(를) 삭제할까요?`, '삭제', () => { g.races = g.races.filter(x => x.id !== rid); commit(g); }));
      f.querySelectorAll('[data-d]').forEach(b => b.addEventListener('click', () => {
        f.elements.dist.value = b.dataset.d;
        f.querySelectorAll('[data-d]').forEach(x => x.classList.toggle('on', x === b));
      }));
      f.elements.date.addEventListener('change', () => { if (f.elements.date.value) f.elements.season.value = +f.elements.date.value.slice(5, 7) <= 6 ? '상반기' : '하반기'; });
    },
    onSubmit: d => {
      const dist = +d.dist;
      if (!d.name.trim() || !(dist > 0)) { toast('대회명과 거리를 입력해 주세요'); return false; }
      const goalSec = readTime(d, 'goal');
      const patch = { name: d.name.trim(), dist, season: d.season, date: d.date || '', goalSec: goalSec || null };
      if (r) Object.assign(r, patch); else g.races.push({ id: uid(), done: false, ...patch });
      commit(g);
    },
  });
}
function raceRecordSheet(gid, rid) {
  const g = getGoal(gid), r = g.races.find(x => x.id === rid);
  openSheet({
    title: '완주 기록 입력',
    body: `<p class="sheet-msg" style="padding-bottom:0"><b>${esc(r.name)}</b> · ${fmtKm(r.dist)}km${r.goalSec ? `<br><span style="color:var(--text3);font-size:14px">목표 기록 ${fmtTime(r.goalSec)}</span>` : ''}</p>`
      + TF('완주 기록', 'rec', r.recordSec ?? null) + F('완주 날짜', 'date', { type: 'date', value: r.doneDate || r.date || todayStr() })
      + TA('소감 (선택)', 'memo', { value: r.memo, ph: '컨디션, 코스, 느낀 점', rows: 3 }),
    submit: r.done ? '수정 저장' : '완주 완료!',
    extra: r.done ? '<button type="button" class="btn lg danger sub" data-clear>기록 지우기</button>' : '',
    onMount: f => f.querySelector('[data-clear]')?.addEventListener('click', () => { r.done = false; r.recordSec = null; closeSheet(); commit(g); }),
    onSubmit: d => {
      const sec = readTime(d, 'rec');
      if (!sec || sec <= 0) { toast('완주 기록(시간)을 입력해 주세요'); return false; }
      r.recordSec = sec; r.done = true; r.doneDate = d.date || todayStr(); r.memo = d.memo.trim();
      commit(g);
    },
  });
}

/* ----- 자격증 ----- */
function detailCert(g) {
  const total = g.steps.length, done = g.steps.filter(s => s.done).length, next = g.steps.find(s => !s.done);
  const mins = sum(g.study, s => s.min), wk = sum(g.study.filter(s => daysBetween(s.date, todayStr()) <= 6 && daysBetween(s.date, todayStr()) >= 0), s => s.min);
  const days = new Set(g.study.map(s => s.date)).size;
  const sub = next ? `다음 단계 · ${esc(next.name)}${next.date ? ` (${dday(next.date)})` : ''}` : '모든 단계를 통과했어요!';
  const study = sortedLogs(g.study);
  return `${hero(g, `${done}<small>/ ${total}단계</small>`, sub)}
    <div class="stats">${stat('총 공부', fmtN(mins / 60), '시간')}${stat('최근 7일', fmtN(wk / 60), '시간')}${stat('공부한 날', days, '일')}</div>
    ${section('진행 단계', `<button class="link-btn" data-act="step-add" data-id="${g.id}">+ 단계 추가</button>`)}
    <div class="list steps">${g.steps.map(s => `<div class="step ${s.done ? 'on' : ''} ${next === s ? 'next' : ''}">
      <button class="dot" data-act="step-toggle" data-id="${g.id}" data-s="${s.id}" aria-label="${esc(s.name)} ${s.done ? '완료 취소' : '완료'}" aria-pressed="${s.done}">✓</button>
      <button class="grow" data-act="step-edit" data-id="${g.id}" data-s="${s.id}"><b>${esc(s.name)}</b><small>${[s.date ? fmtDY(s.date) : (s.done ? '' : '눌러서 일정 입력'), s.done && s.doneDate ? fmtD(s.doneDate) + ' 통과' : ''].filter(Boolean).join(' · ') || '통과'}</small></button>
      ${!s.done && s.date ? `<span class="dd">${dday(s.date)}</span>` : ''}</div>`).join('')}</div>
    ${section('공부 기록', `<button class="link-btn" data-act="log-add" data-k="study" data-id="${g.id}">+ 공부 기록</button>`)}
    ${study.length ? `<div class="list">${study.slice(0, 30).map(l => `<button class="row-item" data-act="log-edit" data-k="study" data-id="${g.id}" data-l="${l.id}"><div class="grow"><b>${fmtMin(l.min)}</b><small>${fmtD(l.date)}${l.memo ? ' · ' + esc(l.memo) : ''}</small></div><span class="chev">›</span></button>`).join('')}</div>`
      : `<div class="card empty-goal" style="padding:28px 20px"><p>오늘 공부한 시간을 남겨 보세요</p><button class="btn weak" data-act="log-add" data-k="study" data-id="${g.id}">+ 첫 기록 남기기</button></div>`}`;
}
function stepSheet(gid, sid) {
  const g = getGoal(gid), s = sid ? g.steps.find(x => x.id === sid) : null;
  openSheet({
    title: s ? '단계 수정' : '단계 추가',
    body: F('단계 이름', 'name', { value: s?.name, req: 1, ph: '예) 필기시험', len: 40 }) + F('일정 (선택)', 'date', { type: 'date', value: s?.date }),
    extra: s ? '<button type="button" class="btn lg danger sub" data-del>삭제</button>' : '',
    onMount: f => f.querySelector('[data-del]')?.addEventListener('click', () => { g.steps = g.steps.filter(x => x.id !== sid); closeSheet(); commit(g); }),
    onSubmit: d => {
      if (!d.name.trim()) { toast('단계 이름을 입력해 주세요'); return false; }
      if (s) { s.name = d.name.trim(); s.date = d.date || ''; } else g.steps.push({ id: uid(), name: d.name.trim(), date: d.date || '', done: false });
      commit(g);
    },
  });
}

/* ----- 횟수·수량 ----- */
function detailCount(g) {
  const cur = countNow(g), rem = Math.max(0, g.target - cur);
  const mv = Array(12).fill(0); g.logs.forEach(l => { mv[monthOf(l.date)] += l.amount; });
  let proj = '-', insight = '';
  if (S.year === YEAR_NOW && cur > 0 && !g.doneAt) {
    const p = cur / dayOfYear() * daysInYear();
    proj = fmtN(Math.round(p));
    insight = p >= g.target ? `지금 속도라면 올해 말 약 <b>${fmtN(Math.round(p))}${g.unit}</b>로 목표를 넘길 수 있어요 👍` : `지금 속도라면 올해 말 약 <b>${fmtN(Math.round(p))}${g.unit}</b>예요. 목표까지 조금 더 속도를 내요 💪`;
  }
  const logs = sortedLogs(g.logs);
  return `${hero(g, `${fmtN(cur)}<small>/ ${fmtN(g.target)}${esc(g.unit)}</small>`, rem ? `${fmtN(rem)}${esc(g.unit)} 남았어요` : '목표 수량을 모두 채웠어요!')}
    <div class="stats">${stat('남은 양', fmtN(rem), g.unit)}${stat('기록 횟수', g.logs.length, '회')}${stat('연말 예상', proj, proj === '-' ? '' : g.unit)}</div>
    ${insight ? `<div class="insight">${insight}</div>` : ''}
    <div class="card"><div class="actions" style="margin:0"><button class="btn primary flex1" style="height:50px;font-size:16px" data-act="count-quick" data-id="${g.id}">+ ${fmtN(g.step)}${esc(g.unit)} 기록</button><button class="btn weak" style="height:50px" data-act="log-add" data-k="count" data-id="${g.id}">직접 입력</button></div></div>
    ${monthChart(mv.map(v => Math.round(v * 10) / 10), '월별 기록', `단위: ${esc(g.unit)}`)}
    ${section('기록')}
    ${logs.length ? `<div class="list">${logs.slice(0, 40).map(l => `<button class="row-item" data-act="log-edit" data-k="count" data-id="${g.id}" data-l="${l.id}"><div class="grow"><b>+${fmtN(l.amount)}${esc(g.unit)}</b><small>${fmtD(l.date)}${l.memo ? ' · ' + esc(l.memo) : ''}</small></div><span class="chev">›</span></button>`).join('')}</div>` : '<div class="card empty-goal" style="padding:28px 20px"><p>아직 기록이 없어요. 위 버튼으로 첫 기록을 남겨 보세요</p></div>'}`;
}

/* ----- 수치(체중 등) ----- */
function detailWeight(g) {
  const cur = weightNow(g), logs = sortedLogs(g.logs), dir = g.target < g.start ? '줄이기' : '늘리기';
  const diff = cur - g.start;
  return `${hero(g, `${fmtN(cur)}<small>${esc(g.unit)}</small>`, `시작 ${fmtN(g.start)}${esc(g.unit)} → 목표 ${fmtN(g.target)}${esc(g.unit)} (${dir})`)}
    <div class="stats">${stat('시작', fmtN(g.start), g.unit)}${stat('변화', (diff > 0 ? '+' : '') + fmtN(diff), g.unit)}${stat('남은 양', fmtN(Math.abs(cur - g.target)), g.unit)}</div>
    ${weightChart(g)}
    <button class="btn primary lg" data-act="log-add" data-k="weight" data-id="${g.id}">오늘 수치 기록하기</button>
    ${section('기록')}
    ${logs.length ? `<div class="list">${logs.slice(0, 40).map(l => `<button class="row-item" data-act="log-edit" data-k="weight" data-id="${g.id}" data-l="${l.id}"><div class="grow"><b>${fmtN(l.value)}${esc(g.unit)}</b><small>${fmtD(l.date)}</small></div><span class="chev">›</span></button>`).join('')}</div>` : '<div class="card empty-goal" style="padding:28px 20px"><p>첫 기록을 남기면 변화 그래프가 그려져요</p></div>'}`;
}
function weightChart(g) {
  const pts = [{ d: g.created, v: g.start }, ...[...g.logs].sort((a, b) => a.date.localeCompare(b.date)).map(l => ({ d: l.date, v: l.value }))];
  return lineChart(pts, g.target, g.unit, '변화 그래프');
}
// 값의 변화를 꺾은선으로 보여주는 공통 차트 (target 이 있으면 점선으로 표시)
function lineChart(pts, target, unit, title) {
  const vals = pts.map(p => p.v).concat(target ?? []), min = Math.min(...vals), max = Math.max(...vals), rng = max - min || 1;
  const W = 300, H = 110, px = 10, py = 14;
  const x = i => pts.length === 1 ? W / 2 : px + i * (W - 2 * px) / (pts.length - 1);
  const y = v => H - py - (v - min) / rng * (H - 2 * py);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  return `<div class="card"><div class="chart-title"><b>${esc(title)}</b><small>${target != null ? `점선 = 목표 ${fmtN(target)}${esc(unit)}` : `${fmtD(pts[0].d)} ~ ${fmtD(pts[pts.length - 1].d)}`}</small></div>
    <svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(title)}">
      ${target != null ? `<line x1="0" x2="${W}" y1="${y(target)}" y2="${y(target)}" stroke="#03b26c" stroke-width="1.5" stroke-dasharray="4 4"/>` : ''}
      <path d="${line}" fill="none" stroke="var(--blue)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      ${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="3.5" fill="var(--blue)"/>`).join('')}</svg></div>`;
}

/* ----- 몸 변화 (운동 횟수 + 측정값 + 사진) ----- */
function detailBody(g) {
  const cur = countNow(g), rem = Math.max(0, g.target - cur);
  const mv = Array(12).fill(0); g.logs.forEach(l => { mv[monthOf(l.date)] += l.amount; });
  const logs = sortedLogs(g.logs), meas = [...g.meas].sort((a, b) => a.date.localeCompare(b.date)), m = g.metric;
  const mFirst = meas[0], mLast = meas[meas.length - 1];
  const mdiff = meas.length > 1 ? mLast.value - mFirst.value : null;
  const weekCnt = g.logs.filter(l => { const n = daysBetween(l.date, todayStr()); return n >= 0 && n <= 6; }).length;
  return `${hero(g, `${fmtN(cur)}<small>/ ${fmtN(g.target)}${esc(g.unit)}</small>`, rem ? `${fmtN(rem)}${esc(g.unit)} 더 하면 목표 달성이에요` : '목표 운동량을 모두 채웠어요!')}
    <div class="stats">${stat('남은 양', fmtN(rem), g.unit)}${stat('최근 7일', weekCnt, '번')}${stat('변화 사진', photosOf(g).length, '장')}</div>
    <div class="card"><div class="actions" style="margin:0"><button class="btn primary flex1" style="height:50px;font-size:16px" data-act="count-quick" data-id="${g.id}">💪 오늘 운동 ${fmtN(g.step)}${esc(g.unit)} 기록</button><button class="btn weak" style="height:50px" data-act="log-add" data-k="count" data-id="${g.id}">직접 입력</button></div></div>
    ${photoSection(g)}
    ${m ? `${section(`${esc(m.name)} 변화`, `<button class="link-btn" data-act="log-add" data-k="meas" data-id="${g.id}">+ 측정 기록</button>`)}
      ${meas.length ? `<div class="stats" style="grid-template-columns:repeat(2,1fr)">${stat('처음', fmtN(mFirst.value), m.unit)}${stat('최근', fmtN(mLast.value), m.unit)}</div>
        ${meas.length > 1 ? `<div class="insight">${esc(m.name)}이(가) ${fmtD(mFirst.date)}보다 <b>${mdiff > 0 ? '+' : ''}${fmtN(mdiff)}${esc(m.unit)}</b> 변했어요</div>${lineChart(meas.map(x => ({ d: x.date, v: x.value })), null, m.unit, `${m.name} 그래프`)}` : ''}
        <div class="list">${[...meas].reverse().slice(0, 10).map(l => `<button class="row-item" data-act="log-edit" data-k="meas" data-id="${g.id}" data-l="${l.id}"><div class="grow"><b>${fmtN(l.value)}${esc(m.unit)}</b><small>${fmtD(l.date)}</small></div><span class="chev">›</span></button>`).join('')}</div>`
        : `<div class="card empty-goal" style="padding:28px 20px"><p>${esc(m.name)}을(를) 재서 기록하면 변화가 그래프로 보여요</p><button class="btn weak" data-act="log-add" data-k="meas" data-id="${g.id}">+ 첫 측정 기록</button></div>`}` : ''}
    ${monthChart(mv.map(v => Math.round(v * 10) / 10), '월별 운동', `단위: ${esc(g.unit)}`)}
    ${section('운동 기록')}
    ${logs.length ? `<div class="list">${logs.slice(0, 40).map(l => `<button class="row-item" data-act="log-edit" data-k="count" data-id="${g.id}" data-l="${l.id}"><div class="grow"><b>+${fmtN(l.amount)}${esc(g.unit)}</b><small>${fmtD(l.date)}${l.memo ? ' · ' + esc(l.memo) : ''}</small></div><span class="chev">›</span></button>`).join('')}</div>` : '<div class="card empty-goal" style="padding:28px 20px"><p>운동한 날 위 버튼으로 기록해 보세요</p></div>'}`;
}

/* ----- 변화 사진 (모든 목표에서 사용 가능) ----- */
function phImg(p, thumb = true) { return `<img data-photo="${p.id}${thumb ? ':t' : ''}" alt="${fmtDY(p.date)} 사진" loading="lazy">`; }
function photoSection(g, optional = false) {
  const ps = photosSorted(g);
  const title = optional ? '📷 변화 사진' : '📷 변화 사진';
  const addBtn = `<button class="link-btn" data-act="photo-add" data-id="${g.id}">+ 사진 추가</button>`;
  if (!ps.length) {
    return `${section(title, optional ? '' : addBtn)}<div class="card empty-goal" style="padding:${optional ? 22 : 28}px 20px"><div class="big" style="font-size:34px">📷</div><p>${optional ? '원하면 사진으로도 과정을 남겨 보세요' : '사진을 올려 변화를 눈으로 확인해 보세요<br>(첫 사진이 "비포" 가 돼요)'}</p><button class="btn weak" data-act="photo-add" data-id="${g.id}">+ 첫 사진 올리기</button></div>`;
  }
  const first = ps[0], last = ps[ps.length - 1];
  return `${section(title, `${addBtn}`)}
    ${ps.length > 1 ? `<div class="card">
      <div class="ba"><button class="ba-cell" data-act="photo-view" data-id="${g.id}" data-p="${first.id}">${phImg(first, false)}<span class="tag">BEFORE · ${fmtD(first.date)}</span></button>
        <button class="ba-cell" data-act="photo-view" data-id="${g.id}" data-p="${last.id}">${phImg(last, false)}<span class="tag now">NOW · ${fmtD(last.date)}</span></button></div>
      <div class="ba-foot"><b>${Math.max(0, daysBetween(first.date, last.date))}일</b>의 변화 <button class="btn primary" style="margin-left:auto" data-act="photo-compare" data-id="${g.id}">⇄ 슬라이더로 비교</button></div></div>` : ''}
    <div class="photo-grid">${ps.map(p => `<button class="ph" data-act="photo-view" data-id="${g.id}" data-p="${p.id}">${phImg(p)}<span>${fmtD(p.date)}</span>${p.memo ? '<i>📝</i>' : ''}</button>`).join('')}
      <button class="ph add" data-act="photo-add" data-id="${g.id}" aria-label="사진 추가"><b>+</b></button></div>`;
}
function photoAddSheet(gid) {
  const g = getGoal(gid);
  let blobs = [], thumbs = [], busy = false;
  openSheet({
    title: '변화 사진 추가',
    body: `<button type="button" class="drop" data-pick><span class="big">📷</span><b>사진 선택 · 촬영</b><small>여러 장을 한꺼번에 고를 수 있어요</small><div class="prev" data-prev></div></button>
      <input type="file" accept="image/*" multiple hidden data-file>
      ${F('촬영 날짜', 'date', { type: 'date', value: todayStr(), req: 1 })}
      ${F('메모 (선택)', 'memo', { ph: '예) 4주차, 아침 공복', len: 60 })}
      <p class="hint">사진은 이 기기 안에만 저장되고, 저장 공간을 아끼려고 자동으로 줄여서 보관해요.</p>`,
    submit: '저장',
    onMount: f => {
      const inp = f.querySelector('[data-file]'), prev = f.querySelector('[data-prev]');
      f.querySelector('[data-pick]').addEventListener('click', () => inp.click());
      inp.addEventListener('change', async () => {
        const files = [...inp.files]; if (!files.length) return;
        busy = true; prev.innerHTML = '<small>처리 중…</small>'; blobs = []; thumbs = [];
        try {
          for (const file of files) { blobs.push(await shrinkImage(file, 1280, 0.82)); thumbs.push(await shrinkImage(file, 360, 0.75)); }
          prev.innerHTML = thumbs.slice(0, 4).map(b => `<img src="${URL.createObjectURL(b)}" alt="선택한 사진">`).join('') + (thumbs.length > 4 ? `<em>+${thumbs.length - 4}</em>` : '');
        } catch (e) { blobs = []; thumbs = []; prev.innerHTML = ''; toast('사진을 읽지 못했어요. 다른 사진을 선택해 주세요'); }
        busy = false;
      });
    },
    onSubmit: d => {
      if (busy) { toast('사진을 처리하는 중이에요'); return false; }
      if (!blobs.length) { toast('사진을 선택해 주세요'); return false; }
      const entries = blobs.map((b, i) => ({ id: uid(), date: d.date, memo: d.memo.trim(), b, t: thumbs[i] }));
      Promise.all(entries.flatMap(e => [DB.put(e.id, e.b), DB.put(e.id + ':t', e.t)])).then(() => {
        entries.forEach(e => photosOf(g).push({ id: e.id, date: e.date, memo: e.memo }));
        commit(g); toast(`사진 ${entries.length}장을 저장했어요`);
      }).catch(() => toast('사진 저장에 실패했어요. 저장 공간을 확인해 주세요'));
    },
  });
}
function photoViewSheet(gid, pid) {
  const g = getGoal(gid), p = photosOf(g).find(x => x.id === pid);
  if (!p) return;
  const ps = photosSorted(g), i = ps.findIndex(x => x.id === pid), first = ps[0];
  openSheet({
    title: i === 0 ? '비포 사진' : `${fmtDY(p.date)} 사진`,
    body: `<div class="viewer">${phImg(p, false)}</div>
      <p class="hint" style="text-align:center">${i === 0 ? '시작 사진' : `시작보다 ${daysBetween(first.date, p.date)}일 뒤`} · 총 ${ps.length}장 중 ${i + 1}번째</p>
      ${F('날짜', 'date', { type: 'date', value: p.date, req: 1 })}${F('메모', 'memo', { value: p.memo, ph: '선택', len: 60 })}`,
    submit: '저장',
    extra: '<button type="button" class="btn lg danger sub" data-del>삭제</button>',
    onMount: f => f.querySelector('[data-del]').addEventListener('click', () => confirmBox('사진 삭제', '이 사진을 삭제할까요?\n삭제하면 되돌릴 수 없어요.', '삭제', () => { g.photos = photosOf(g).filter(x => x.id !== pid); dropPhoto(pid); commit(g); })),
    onSubmit: d => { p.date = d.date; p.memo = d.memo.trim(); commit(g); },
  });
}
function photoCompareSheet(gid) {
  const g = getGoal(gid), ps = photosSorted(g);
  if (ps.length < 2) { toast('사진이 2장 이상 있어야 비교할 수 있어요'); return; }
  const opt = (sel) => ps.map(p => `<option value="${p.id}"${p.id === sel ? ' selected' : ''}>${fmtDY(p.date)}${p.memo ? ' · ' + esc(p.memo.slice(0, 6)) : ''}</option>`).join('');
  openSheet({
    title: '변화 비교', submit: null,
    body: `<div class="cmp" data-cmp>
        <img data-photo="${ps[ps.length - 1].id}" data-role="after" alt="이후 사진">
        <div class="top" data-top><img data-photo="${ps[0].id}" data-role="before" alt="이전 사진"></div>
        <span class="tag l" data-tl>BEFORE</span><span class="tag r" data-tr>AFTER</span>
        <div class="line" data-line><i>⇄</i></div>
        <input type="range" min="0" max="100" value="50" aria-label="전후 비교 슬라이더" data-range>
      </div>
      <div class="field-row cmp-sel"><label class="field"><span>이전 (왼쪽)</span><select data-sel="before">${opt(ps[0].id)}</select></label><label class="field"><span>이후 (오른쪽)</span><select data-sel="after">${opt(ps[ps.length - 1].id)}</select></label></div>
      <p class="hint" data-gap style="text-align:center;margin-top:12px"></p>`,
    onMount: f => {
      const range = f.querySelector('[data-range]'), top = f.querySelector('[data-top]'), line = f.querySelector('[data-line]');
      const upd = () => { const v = +range.value; top.style.clipPath = `inset(0 ${100 - v}% 0 0)`; line.style.left = v + '%'; };
      const gap = () => {
        const a = ps.find(p => p.id === f.querySelector('[data-sel=before]').value), b = ps.find(p => p.id === f.querySelector('[data-sel=after]').value);
        f.querySelector('[data-gap]').textContent = `${fmtDY(a.date)} → ${fmtDY(b.date)} · ${Math.abs(daysBetween(a.date, b.date))}일의 변화`;
        f.querySelector('[data-tl]').textContent = fmtD(a.date); f.querySelector('[data-tr]').textContent = fmtD(b.date);
      };
      range.addEventListener('input', upd); upd(); gap();
      f.querySelectorAll('[data-sel]').forEach(s => s.addEventListener('change', () => {
        f.querySelector(`img[data-role=${s.dataset.sel}]`).dataset.photo = s.value;
        hydratePhotos(f); gap();
      }));
    },
  });
}

/* ----- 체크리스트 ----- */
function detailMilestone(g) {
  const done = g.items.filter(i => i.done).length;
  return `${hero(g, `${done}<small>/ ${g.items.length}개 완료</small>`, g.items.length - done ? `${g.items.length - done}개만 더 하면 달성이에요` : g.items.length ? '모든 항목을 완료했어요!' : '할 일을 추가해 보세요')}
    ${section('체크리스트', `<button class="link-btn" data-act="item-add" data-id="${g.id}">+ 항목 추가</button>`)}
    ${g.items.length ? `<div class="list">${g.items.map(i => `<div class="check-item ${i.done ? 'on' : ''}" style="padding:0"><button class="ck" style="padding:15px 0 15px 18px" data-act="item-toggle" data-id="${g.id}" data-i="${i.id}" aria-label="${esc(i.text)} ${i.done ? '완료 취소' : '완료'}" aria-pressed="${i.done}"><span class="dot">✓</span></button><button class="tx" style="flex:1;text-align:left;padding:15px 18px 15px 0;font-size:16px" data-act="item-edit" data-id="${g.id}" data-i="${i.id}">${esc(i.text)}</button></div>`).join('')}</div>` : '<div class="card empty-goal" style="padding:28px 20px"><p>첫 항목을 추가해 보세요</p></div>'}`;
}
function itemSheet(gid, iid) {
  const g = getGoal(gid), it = iid ? g.items.find(x => x.id === iid) : null;
  openSheet({
    title: it ? '항목 수정' : '항목 추가',
    body: F('할 일', 'text', { value: it?.text, req: 1, ph: '예) 건강검진 예약', len: 60 }),
    extra: it ? '<button type="button" class="btn lg danger sub" data-del>삭제</button>' : '',
    onMount: f => f.querySelector('[data-del]')?.addEventListener('click', () => { g.items = g.items.filter(x => x.id !== iid); closeSheet(); commit(g); }),
    onSubmit: d => {
      if (!d.text.trim()) { toast('내용을 입력해 주세요'); return false; }
      if (it) it.text = d.text.trim(); else g.items.push({ id: uid(), text: d.text.trim(), done: false });
      commit(g);
    },
  });
}

/* ----- 로그(기록) 공통 시트 ----- */
const LOGS = {
  count: {
    key: 'logs', title: '기록',
    form: (g, l) => NUM(`수량 (${esc(g.unit)})`, 'amount', { value: l?.amount ?? g.step, req: 1, min: 0 }) + F('날짜', 'date', { type: 'date', value: l?.date || todayStr(), req: 1 }) + F('메모', 'memo', { value: l?.memo, ph: '선택', len: 60 }),
    read: d => (+d.amount > 0 ? { amount: +d.amount, date: d.date, memo: d.memo.trim() } : null),
  },
  run: {
    key: 'logs', title: '훈련 기록',
    form: (g, l) => NUM('거리 (km)', 'dist', { value: l?.dist, req: 1, min: 0.1, ph: '예) 10' }) + TF('시간 (선택)', 't', l?.sec ?? null) + F('날짜', 'date', { type: 'date', value: l?.date || todayStr(), req: 1 }) + F('메모', 'memo', { value: l?.memo, ph: '코스, 컨디션 등', len: 60 }),
    read: d => (+d.dist > 0 ? { dist: +d.dist, sec: readTime(d, 't') || 0, date: d.date, memo: d.memo.trim() } : null),
  },
  study: {
    key: 'study', title: '공부 기록',
    form: (g, l) => TF('공부 시간', 't', l ? l.min * 60 : null, 2) + F('날짜', 'date', { type: 'date', value: l?.date || todayStr(), req: 1 }) + F('공부한 내용', 'memo', { value: l?.memo, ph: '예) 산업안전관리론 1~2장', len: 60 }),
    read: d => { const s = readTime(d, 't'); return s > 0 ? { min: Math.round(s / 60), date: d.date, memo: d.memo.trim() } : null; },
  },
  meas: {
    key: 'meas', title: '측정 기록',
    form: (g, l) => NUM(`${esc(g.metric.name)} (${esc(g.metric.unit)})`, 'value', { value: l?.value ?? ([...g.meas].sort((a, b) => b.date.localeCompare(a.date))[0]?.value ?? ''), req: 1 }) + F('날짜', 'date', { type: 'date', value: l?.date || todayStr(), req: 1 }),
    read: d => (isFinite(+d.value) && d.value !== '' ? { value: +d.value, date: d.date } : null),
  },
  weight: {
    key: 'logs', title: '수치 기록',
    form: (g, l) => NUM(`현재 값 (${esc(g.unit)})`, 'value', { value: l?.value ?? weightNow(g), req: 1 }) + F('날짜', 'date', { type: 'date', value: l?.date || todayStr(), req: 1 }),
    read: d => (isFinite(+d.value) && d.value !== '' ? { value: +d.value, date: d.date } : null),
  },
};
function logSheet(gid, kind, lid) {
  const g = getGoal(gid), cfg = LOGS[kind], arr = g[cfg.key], l = lid ? arr.find(x => x.id === lid) : null;
  openSheet({
    title: l ? `${cfg.title} 수정` : `${cfg.title} 추가`,
    body: cfg.form(g, l),
    extra: l ? '<button type="button" class="btn lg danger sub" data-del>삭제</button>' : '',
    onMount: f => f.querySelector('[data-del]')?.addEventListener('click', () => { g[cfg.key] = arr.filter(x => x.id !== lid); closeSheet(); commit(g); }),
    onSubmit: d => {
      const v = cfg.read(d);
      if (!v || !d.date) { toast('값을 확인해 주세요'); return false; }
      if (l) Object.assign(l, v); else arr.push({ id: uid(), ...v });
      commit(g); if (!l) toast('기록했어요');
    },
  });
}

/* ============================================================
   목표 추가 / 수정
   ============================================================ */
function typeFields(type, g = {}) {
  switch (type) {
    case 'books': return NUM('올해 목표 권수', 'target', { value: g.target ?? 24, req: 1, min: 1, im: 'numeric' });
    case 'count': return `<div class="field-row">${NUM('목표 수량', 'target', { value: g.target, req: 1, min: 0.1 })}${F('단위', 'unit', { value: g.unit, req: 1, ph: '회, 일, 권…', len: 6 })}</div>${NUM('빠른 기록 단위', 'step', { value: g.step ?? 1, req: 1, min: 0.1 })}<p class="hint">"+버튼" 한 번에 기록되는 양이에요</p>`;
    case 'body': return `<div class="field-row">${NUM('목표 운동 횟수', 'target', { value: g.target, req: 1, min: 1 })}${F('단위', 'unit', { value: g.unit ?? '회', req: 1, ph: '회, 일…', len: 6 })}</div>
      <div class="field-row">${F('측정할 항목 (선택)', 'mname', { value: g.metric?.name, ph: '허리둘레, 체중…', len: 10 })}${F('단위', 'munit', { value: g.metric?.unit, ph: 'cm, kg…', len: 6 })}</div><p class="hint">측정 항목을 적으면 값의 변화를 그래프로 볼 수 있어요. 비워 두면 운동 횟수와 사진만 기록해요.</p>`;
    case 'weight': return `<div class="field-row">${NUM('시작 값', 'start', { value: g.start, req: 1 })}${NUM('목표 값', 'target', { value: g.target, req: 1 })}</div>${F('단위', 'unit', { value: g.unit, req: 1, ph: 'kg', len: 6 })}`;
    case 'milestone': return g.id ? '' : TA('할 일 목록 (한 줄에 하나씩)', 'items', { value: (g.items || []).join('\n'), rows: 5, ph: '예)\n자료 모으기\n초안 작성\n최종 제출' });
    case 'running': return g.id ? '' : '<p class="hint">상반기 하프 · 하반기 풀마라톤 목표가 기본으로 들어가요. 대회명·거리는 나중에 바꿀 수 있어요.</p>';
    case 'cert': return g.id ? '' : '<p class="hint">필기·실기 단계가 기본으로 들어가요. 일정은 나중에 입력하세요.</p>';
  }
  return '';
}
function readTypeFields(type, d) {
  switch (type) {
    case 'books': return { target: Math.max(1, Math.round(+d.target)) };
    case 'count': return { target: +d.target, unit: d.unit.trim(), step: +d.step || 1 };
    case 'body': return { target: +d.target, unit: d.unit.trim(), step: 1, metric: d.mname.trim() ? { name: d.mname.trim(), unit: (d.munit || '').trim() } : null };
    case 'weight': return { start: +d.start, target: +d.target, unit: d.unit.trim() };
  }
  return {};
}
function addGoalSheet() {
  const taken = new Set(yearGoals().map(g => g.title));
  openSheet({
    title: '어떤 목표를 세울까요?', submit: null,
    body: `<label class="field" style="margin-top:4px"><span class="sr">목표 검색</span><input type="search" data-q placeholder="🔍 목표 검색 (예: 복근, 저축, 영어)" enterkeyhint="search"></label>
      <button type="button" class="custom-row" data-custom><span class="e">✏️</span><div><b>나만의 목표 직접 만들기</b><small>이름·아이콘·유형을 자유롭게 정해요</small></div><span class="chev">›</span></button>
      <div data-nomatch hidden><p class="hint" style="margin:14px 0 8px" data-nomsg></p><button type="button" class="btn primary lg" data-custom-q></button></div>
      <div data-cats>${TEMPLATES.map((c, ci) => `<section data-cat><div class="tpl-cat">${c.cat}</div><div class="tpl-grid">${c.list.map((t, ti) => `<button type="button" class="tpl ${c.cat.startsWith('⭐') ? 'mine' : ''}" data-tpl="${ci}:${ti}" data-s="${esc((t.title + ' ' + t.desc + ' ' + c.cat).toLowerCase())}"><span class="e">${t.emoji}</span><b>${t.title}</b><small>${t.desc}${taken.has(t.title) ? ' · 이미 있음' : ''}</small></button>`).join('')}</div></section>`).join('')}</div>`,
    onMount: f => {
      f.querySelectorAll('[data-tpl]').forEach(b => b.addEventListener('click', () => {
        const [ci, ti] = b.dataset.tpl.split(':').map(Number);
        newGoalSheet(TEMPLATES[ci].list[ti]);
      }));
      f.querySelector('[data-custom]').addEventListener('click', () => customGoalSheet());
      const q = f.querySelector('[data-q]'), nm = f.querySelector('[data-nomatch]'), cq = f.querySelector('[data-custom-q]');
      q.addEventListener('input', () => {
        const k = q.value.trim().toLowerCase();
        let any = 0;
        f.querySelectorAll('[data-cat]').forEach(sec => {
          let n = 0;
          sec.querySelectorAll('[data-tpl]').forEach(b => { const ok = !k || b.dataset.s.includes(k); b.hidden = !ok; n += ok; });
          sec.hidden = !n; any += n;
        });
        nm.hidden = !(k && !any);
        if (k && !any) { f.querySelector('[data-nomsg]').textContent = `"${q.value.trim()}"에 맞는 목표가 없어요.`; cq.textContent = `✏️ "${q.value.trim()}" 목표 직접 만들기`; }
      });
      cq.addEventListener('click', () => customGoalSheet({ title: q.value.trim() }));
    },
  });
}
// 템플릿에 없는 목표를 자유롭게 만든다: 이름·아이콘·유형을 직접 고른다
function customGoalSheet(pre = {}) {
  let cur = pre.type || 'count', emoji = pre.emoji || '🎯';
  openSheet({
    title: '나만의 목표 만들기',
    body: `<div class="field-row"><div style="flex:none;width:84px">${F('아이콘', 'emoji', { value: emoji, req: 1, len: 12 })}</div>${F('목표 이름', 'title', { value: pre.title, req: 1, ph: '예) 매일 물 2L 마시기', len: 30 })}</div>
      <div class="pick" style="margin-top:10px">${EMOJI_QUICK.map(e => `<button type="button" data-e="${e}" aria-label="${e}">${e}</button>`).join('')}</div>
      <div class="field"><span>어떤 방식으로 관리할까요?</span><div class="type-list">${CUSTOM_TYPES.map(t => `<button type="button" data-type="${t.type}"><b>${t.label}</b><small>${t.desc}</small></button>`).join('')}</div></div>
      <div data-fields></div>`,
    submit: '목표 만들기',
    onMount: f => {
      const box = f.querySelector('[data-fields]');
      const setType = t => {
        cur = t;
        f.querySelectorAll('[data-type]').forEach(b => b.classList.toggle('on', b.dataset.type === t));
        const def = CUSTOM_TYPES.find(x => x.type === t).defaults;
        box.innerHTML = typeFields(t, { ...def, items: [] });
      };
      f.querySelectorAll('[data-type]').forEach(b => b.addEventListener('click', () => setType(b.dataset.type)));
      f.querySelectorAll('[data-e]').forEach(b => b.addEventListener('click', () => { f.elements.emoji.value = b.dataset.e; }));
      setType(cur);
    },
    onSubmit: d => {
      if (!d.title.trim()) { toast('목표 이름을 입력해 주세요'); return false; }
      const def = CUSTOM_TYPES.find(x => x.type === cur).defaults;
      const base = { type: cur, title: d.title.trim(), emoji: d.emoji.trim() || '🎯', color: S.goals.length % COLORS.length, ...def };
      const g = makeGoal(base, readTypeFields(cur, d));
      if (!validNewGoal(g)) { toast('목표 수치를 확인해 주세요'); return false; }
      if (cur === 'milestone') g.items = (d.items || '').split('\n').map(s => s.trim()).filter(Boolean).map(text => ({ id: uid(), text, done: false }));
      S.goals.push(g); homeFilter = 'all'; commit(g); toast('목표를 추가했어요 🎯');
    },
  });
}
const validNewGoal = g => !((g.type === 'weight' && (g.start === g.target || isNaN(g.start) || isNaN(g.target))) || ((g.type === 'count' || g.type === 'body') && !(g.target > 0)));
function newGoalSheet(t) {
  openSheet({
    title: '목표 설정',
    body: `<div class="field-row"><div style="flex:none;width:84px">${F('아이콘', 'emoji', { value: t.emoji, req: 1, len: 12 })}</div>${F('목표 이름', 'title', { value: t.title, req: 1, len: 30 })}</div>${typeFields(t.type, { ...t, items: t.items })}`,
    submit: '목표 만들기',
    onSubmit: d => {
      if (!d.title.trim()) { toast('목표 이름을 입력해 주세요'); return false; }
      const base = { ...t, title: d.title.trim(), emoji: d.emoji.trim() || t.emoji };
      const g = makeGoal(base, readTypeFields(t.type, d));
      if (t.type === 'milestone') g.items = (d.items || '').split('\n').map(s => s.trim()).filter(Boolean).map(text => ({ id: uid(), text, done: false }));
      if (!validNewGoal(g)) { toast('목표 수치를 확인해 주세요'); return false; }
      S.goals.push(g);
      homeFilter = 'all';
      commit(g);
      toast('목표를 추가했어요 🎯');
      return;
    },
  });
}
function editGoalSheet(g) {
  openSheet({
    title: '목표 수정',
    body: `<div class="field-row"><div style="flex:none;width:84px">${F('아이콘', 'emoji', { value: g.emoji, req: 1, len: 12 })}</div>${F('목표 이름', 'title', { value: g.title, req: 1, len: 30 })}</div>${typeFields(g.type, g)}${swatches(g.color)}`,
    onSubmit: d => {
      if (!d.title.trim()) { toast('목표 이름을 입력해 주세요'); return false; }
      Object.assign(g, { title: d.title.trim(), emoji: d.emoji.trim() || g.emoji, color: +d.color || 0 }, readTypeFields(g.type, d));
      commit(g);
    },
  });
}

/* ---------- 백업 ---------- */
function backupJSON() { return JSON.stringify({ app: 'achievements', exportedAt: new Date().toISOString(), data: S }, null, 2); }
const blobToDataURL = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
// 사진까지 포함한 전체 백업 (사진은 base64 로 담는다)
async function backupWithPhotos() {
  const all = await DB.all(), photos = {};
  for (const [k, b] of Object.entries(all)) photos[k] = await blobToDataURL(b);
  return JSON.stringify({ app: 'achievements', exportedAt: new Date().toISOString(), data: S, photos });
}
async function exportBackup() {
  const name = `achievements-${todayStr()}.json`;
  let json;
  try { json = await backupWithPhotos(); } catch (e) { json = backupJSON(); toast('사진을 담지 못해 기록만 백업해요'); }
  const file = new File([json], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: '성취 백업' }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('백업 파일을 저장했어요');
}
function applyImport(text) {
  try {
    const o = JSON.parse(text), d = o.data || o;
    if (!d || !Array.isArray(d.goals)) throw new Error('형식 오류');
    const np = o.photos ? Object.keys(o.photos).filter(k => !k.endsWith(':t')).length : 0;
    confirmBox('백업 가져오기', `현재 데이터를 지우고 목표 ${d.goals.length}개${np ? `와 사진 ${np}장` : ''}을 복원할까요?`, '복원하기', async () => {
      try {
        await DB.clear(); Object.values(urlCache).forEach(p => p.then(u => u && URL.revokeObjectURL(u))); for (const k in urlCache) delete urlCache[k];
        for (const [k, url] of Object.entries(o.photos || {})) await DB.put(k, await (await fetch(url)).blob());
      } catch (e) { toast('사진 복원 중 문제가 있었어요'); }
      S = { v: 1, year: d.year || YEAR_NOW, goals: d.goals, hideInstall: !!d.hideInstall }; save(); render(); toast('복원했어요');
    });
  } catch (e) { toast('올바른 백업 데이터가 아니에요'); }
}
function importSheet() {
  openSheet({
    title: '백업 가져오기',
    body: `<button type="button" class="btn weak lg" data-pick style="margin-top:8px">📁 백업 파일 선택</button>
      <input type="file" accept="application/json,.json" hidden data-file>
      ${TA('또는 복사한 백업 내용 붙여넣기', 'text', { rows: 5, ph: '{ "app": "achievements", ... }' })}`,
    submit: '붙여넣은 내용으로 복원',
    onMount: f => {
      const inp = f.querySelector('[data-file]');
      f.querySelector('[data-pick]').addEventListener('click', () => inp.click());
      inp.addEventListener('change', () => { const file = inp.files[0]; if (!file) return; file.text().then(t => { closeSheet(); setTimeout(() => applyImport(t), 100); }); });
    },
    onSubmit: d => { if (!d.text.trim()) { toast('내용을 붙여넣어 주세요'); return false; } setTimeout(() => applyImport(d.text), 100); },
  });
}

/* ============================================================
   이벤트
   ============================================================ */
let cameFromList = false;
const ACT = {
  open: ({ id }) => { cameFromList = true; location.hash = `#/g/${id}`; },
  back: () => { if (cameFromList && history.length > 1) history.back(); else location.replace('#/'); },
  year: ({ d }) => { S.year += +d; save(); render(); },
  filter: ({ k }) => { homeFilter = k; render(); },
  'hide-install': () => { S.hideInstall = true; save(); render(); },
  'sheet-close': closeSheet,
  'cel-close': () => { $('#celebrate').classList.remove('open'); setTimeout(flushCelebrate, 300); },
  'add-goal': addGoalSheet,
  seed: () => {
    const picks = TEMPLATES[0].list;
    picks.forEach(t => { if (!yearGoals().some(g => g.type === t.type && g.title === t.title)) S.goals.push(makeGoal(t)); });
    homeFilter = 'all'; save(); render(); toast('대표 목표 3개를 만들었어요 🎯');
  },
  'goal-menu': ({ id }) => {
    const g = getGoal(id);
    const items = [{ icon: '✏️', label: '목표 수정', fn: () => editGoalSheet(g) }];
    if (g.forceDone) items.push({ icon: '↩️', label: '직접 달성 처리 취소', fn: () => { g.forceDone = false; commit(g); } });
    else if (!g.doneAt) items.push({ icon: '🏆', label: '지금 바로 달성 처리', fn: () => { g.forceDone = true; commit(g); } });
    items.push({ icon: '🗑️', label: '목표 삭제', danger: true, fn: () => confirmBox('목표 삭제', `"${g.title}" 목표와 모든 기록이 삭제돼요.`, '삭제', () => { photosOf(g).forEach(p => dropPhoto(p.id)); S.goals = S.goals.filter(x => x.id !== g.id); save(); location.replace('#/'); toast('삭제했어요'); render(); }) });
    menuSheet(g.title, items);
  },
  /* 사진 */
  'photo-add': ({ id }) => photoAddSheet(id),
  'photo-view': ({ id, p }) => photoViewSheet(id, p),
  'photo-compare': ({ id }) => photoCompareSheet(id),
  /* 책 */
  'book-add': ({ id }) => bookSheet(id),
  'book-edit': ({ id, b }) => bookSheet(id, b),
  'book-page': ({ id, b }) => pageSheet(id, b),
  'book-finish': ({ id, b }) => { const g = getGoal(id), bk = g.books.find(x => x.id === b); confirmBox('다 읽으셨나요?', `"${bk.title}" 완독 처리할까요?`, '완독!', () => finishBook(g, bk)); },
  'book-review': ({ id, b }) => reviewSheet(id, b),
  /* 달리기 */
  'race-add': ({ id }) => raceSheet(id),
  'race-edit': ({ id, r }) => raceSheet(id, r),
  'race-record': ({ id, r }) => raceRecordSheet(id, r),
  /* 단계 / 항목 */
  'step-add': ({ id }) => stepSheet(id),
  'step-edit': ({ id, s }) => stepSheet(id, s),
  'step-toggle': ({ id, s }) => { const g = getGoal(id), st = g.steps.find(x => x.id === s); st.done = !st.done; st.doneDate = st.done ? todayStr() : ''; commit(g); },
  'item-add': ({ id }) => itemSheet(id),
  'item-edit': ({ id, i }) => itemSheet(id, i),
  'item-toggle': ({ id, i }) => { const g = getGoal(id), it = g.items.find(x => x.id === i); it.done = !it.done; commit(g); },
  /* 기록 */
  'log-add': ({ id, k }) => logSheet(id, k),
  'log-edit': ({ id, k, l }) => logSheet(id, k, l),
  'count-quick': ({ id }) => { const g = getGoal(id); g.logs.push({ id: uid(), amount: g.step, date: todayStr(), memo: '' }); commit(g); toast(`+${fmtN(g.step)}${g.unit} 기록했어요`); },
  /* 설정 */
  export: exportBackup,
  copy: () => { const t = backupJSON(); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('백업 내용을 복사했어요')).catch(() => toast('복사에 실패했어요. 파일 내보내기를 써 주세요')); },
  import: importSheet,
  reset: () => confirmBox('모든 데이터 지우기', '목표와 기록이 모두 삭제되고 되돌릴 수 없어요.\n백업을 먼저 해두셨나요?', '모두 삭제', () => { DB.clear().catch(() => { }); for (const k in urlCache) delete urlCache[k]; S = { v: 1, year: YEAR_NOW, goals: [], hideInstall: S.hideInstall }; save(); location.replace('#/'); render(); toast('초기화했어요'); }),
};
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]');
  if (!t) return;
  const fn = ACT[t.dataset.act];
  if (fn) fn(t.dataset, t, e);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

/* ---------- 라우팅 & 렌더 ---------- */
const TABS = [['', '홈', '🏠'], ['done', '달성', '🏆'], ['settings', '설정', '⚙️']];
let lastKey = null; const scrollMem = {};
function render() {
  const parts = (location.hash.slice(2) || '').split('/'), r = parts[0] || '';
  let html, tab = true;
  if (r === 'g') {
    const g = getGoal(parts[1]);
    if (!g) { location.replace('#/'); return; }
    html = viewDetail(g); tab = false;
  } else if (r === 'done') html = viewDone();
  else if (r === 'settings') html = viewSettings();
  else html = viewHome();
  const key = location.hash || '#/', keep = key === lastKey, y = window.scrollY;
  $('#view').innerHTML = html;
  const tb = $('#tabbar');
  tb.classList.toggle('hide', !tab);
  tb.innerHTML = TABS.map(([k, l, i]) => `<a class="tab ${k === r ? 'on' : ''}" href="#/${k}" aria-current="${k === r}" style="text-decoration:none"><span class="ico">${i}</span>${l}</a>`).join('');
  if (keep) window.scrollTo(0, y); else window.scrollTo(0, r === 'g' ? 0 : (scrollMem[key] || 0));
  lastKey = key;
  hydratePhotos($('#view'));
}
window.addEventListener('hashchange', () => { if (lastKey) scrollMem[lastKey] = window.scrollY; render(); });

render();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => { });
