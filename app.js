const $ = (id) => document.getElementById(id);

const formEl = $("form");
const birthdateEl = $("birthdate");
const preferenceEl = $("preference");
const errorEl = $("error");
const btnReroll = $("btnReroll");
const btnClear = $("btnClear");

const resultEl = $("result");
const pillMetaEl = $("pillMeta");
const todayTextEl = $("todayText");
const foodNameEl = $("foodName");
const foodDescEl = $("foodDesc");
const chipsEl = $("chips");
const oneLinerEl = $("oneLiner");
const tipEl = $("tip");

const historyListEl = $("historyList");

const STORAGE_KEY = "food-reco-history-v1";
const HISTORY_MAX = 10;

let rerollCount = 0;

function pad2(n) {
  return String(n).padStart(2, "0");
}

function toISODateLocal(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatKoreanDate(d) {
  const days = ["일", "월", "화", "수", "목", "금", "토"];
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${days[d.getDay()]})`;
}

function validateBirthdate(value) {
  if (!value) return "생년월일을 입력해 주세요.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "생년월일 형식이 올바르지 않아요.";

  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "생년월일을 다시 확인해 주세요.";

  const today = new Date();
  const min = new Date("1900-01-01T00:00:00");
  if (d < min) return "1900년 이후 날짜로 입력해 주세요.";

  const todayMid = new Date(`${toISODateLocal(today)}T00:00:00`);
  if (d > todayMid) return "미래 날짜는 입력할 수 없어요.";

  return "";
}

// FNV-1a 32-bit
function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function makeRng(seed) {
  let x = seed >>> 0;
  return function rand() {
    // xorshift32
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 4294967296;
  };
}

function pick(rng, arr) {
  if (!arr.length) return null;
  return arr[Math.floor(rng() * arr.length)];
}

function getZodiac(month, day) {
  // Western zodiac (approx)
  const z = [
    { name: "염소자리", from: [12, 22], to: [1, 19] },
    { name: "물병자리", from: [1, 20], to: [2, 18] },
    { name: "물고기자리", from: [2, 19], to: [3, 20] },
    { name: "양자리", from: [3, 21], to: [4, 19] },
    { name: "황소자리", from: [4, 20], to: [5, 20] },
    { name: "쌍둥이자리", from: [5, 21], to: [6, 21] },
    { name: "게자리", from: [6, 22], to: [7, 22] },
    { name: "사자자리", from: [7, 23], to: [8, 22] },
    { name: "처녀자리", from: [8, 23], to: [9, 22] },
    { name: "천칭자리", from: [9, 23], to: [10, 22] },
    { name: "전갈자리", from: [10, 23], to: [11, 22] },
    { name: "사수자리", from: [11, 23], to: [12, 21] },
  ];

  const inRange = (m, d, from, to) => {
    const [fm, fd] = from;
    const [tm, td] = to;
    if (fm <= tm) {
      if (m < fm || m > tm) return false;
      if (m === fm && d < fd) return false;
      if (m === tm && d > td) return false;
      return true;
    }
    // wraps year end (e.g. Capricorn)
    if (m > fm || m < tm) return true;
    if (m === fm && d >= fd) return true;
    if (m === tm && d <= td) return true;
    return false;
  };

  for (const s of z) {
    if (inRange(month, day, s.from, s.to)) return s.name;
  }
  return "미지의 별자리";
}

function getSeason(month) {
  if ([12, 1, 2].includes(month)) return "겨울";
  if ([3, 4, 5].includes(month)) return "봄";
  if ([6, 7, 8].includes(month)) return "여름";
  return "가을";
}

const FOODS = [
  // Korean
  { name: "김치찌개", desc: "따끈한 국물로 기분을 리셋. 두부/돼지고기 취향대로!", tags: ["한식", "국물", "든든"] },
  { name: "된장찌개", desc: "과하지 않은 깊은 맛. 밥 한 공기 각입니다.", tags: ["한식", "국물", "가벼움"] },
  { name: "비빔밥", desc: "오늘은 섞을수록 맛있다. 계란후라이 추가 추천.", tags: ["한식", "밥", "균형"] },
  { name: "불고기", desc: "달큰한 단짠 밸런스. 쌈 한 번 싸서 크게 한 입.", tags: ["한식", "고기", "단짠"] },
  { name: "삼겹살", desc: "고소한 지방의 행복. 마늘/김치/쌈채소 풀세팅!", tags: ["한식", "고기", "파워"] },
  { name: "칼국수", desc: "면이 당기는 날엔 정답. 김치 곁들이면 완성.", tags: ["한식", "면", "국물"] },
  { name: "떡볶이", desc: "매콤달콤 스트레스 해소. 어묵 추가는 선택 아닌 필수.", tags: ["한식", "매운맛", "분식"] },
  { name: "순두부찌개", desc: "부드러운 순두부에 얼큰한 국물. 속이 편안해져요.", tags: ["한식", "국물", "매운맛"] },
  { name: "제육볶음", desc: "매콤한 불맛으로 텐션 업. 상추쌈으로 밸런스!", tags: ["한식", "매운맛", "고기"] },
  { name: "김밥", desc: "가볍게, 빠르게, 맛있게. 라면이랑 조합도 좋아요.", tags: ["한식", "가벼움", "분식"] },

  // Japanese
  { name: "초밥", desc: "오늘은 깔끔하게 한 점씩. 미소된장국 곁들이면 좋죠.", tags: ["일식", "해산물", "가벼움"] },
  { name: "라멘", desc: "진한 국물로 충전. 면 추가는 오늘만 허락!", tags: ["일식", "면", "국물"] },
  { name: "돈까스", desc: "바삭함이 기분을 바꿔요. 샐러드로 마무리까지.", tags: ["일식", "튀김", "든든"] },
  { name: "규동", desc: "짭조름 달큰한 소고기 덮밥. 속도와 만족 둘 다.", tags: ["일식", "밥", "단짠"] },
  { name: "우동", desc: "부드러운 면발과 담백한 국물. 후루룩 끝.", tags: ["일식", "면", "가벼움"] },

  // Chinese
  { name: "짜장면", desc: "오늘은 클래식. 단무지/양파로 리듬감 있게.", tags: ["중식", "면", "단짠"] },
  { name: "짬뽕", desc: "얼큰한 국물로 기분 반전. 해산물 듬뿍이면 더 좋고요.", tags: ["중식", "면", "매운맛"] },
  { name: "마파두부덮밥", desc: "얼얼한 매력. 밥이랑 같이 먹으면 중독적이에요.", tags: ["중식", "밥", "매운맛"] },
  { name: "탕수육", desc: "바삭 vs 찍먹 vs 부먹… 오늘은 마음 가는 대로!", tags: ["중식", "튀김", "파워"] },
  { name: "볶음밥", desc: "심플한데 강력. 짬뽕국물 곁들이면 완성.", tags: ["중식", "밥", "든든"] },

  // Western
  { name: "파스타", desc: "토마토/크림 중 고민이라면 오늘은 ‘지금 끌리는 쪽’!", tags: ["양식", "면", "기분전환"] },
  { name: "피자", desc: "오늘은 공유해도 좋고, 혼자 다 먹어도 괜찮아요.", tags: ["양식", "치즈", "파워"] },
  { name: "햄버거", desc: "한 입 베어 물면 끝. 감자튀김은 세트의 의무.", tags: ["양식", "든든", "패스트"] },
  { name: "샐러드", desc: "가볍게 리셋. 단백질 토핑 추가하면 포만감도 OK.", tags: ["양식", "가벼움", "건강"] },
  { name: "스테이크", desc: "오늘은 나에게 투자. 굽기는 취향 존중입니다.", tags: ["양식", "고기", "파워"] },

  // Light / snacky
  { name: "쌀국수", desc: "담백한 국물과 향긋한 고수(선택). 부담 없이 좋아요.", tags: ["가벼운", "국물", "면"] },
  { name: "포케", desc: "밥/채소/단백질 조합으로 깔끔하게. 소스는 과하지 않게.", tags: ["가벼운", "밥", "건강"] },
  { name: "토스트", desc: "간단하지만 만족도 높은 선택. 커피랑 찰떡.", tags: ["가벼운", "간편", "브런치"] },
  { name: "요거트볼", desc: "상큼하게 시작/마무리. 과일+견과면 완성.", tags: ["가벼운", "디저트", "건강"] },
  { name: "죽", desc: "속을 편안하게. 오늘은 무리하지 말아도 돼요.", tags: ["가벼운", "따뜻함", "회복"] },
];

function preferenceFilter(preference, food) {
  switch (preference) {
    case "korean":
      return food.tags.includes("한식");
    case "japanese":
      return food.tags.includes("일식");
    case "chinese":
      return food.tags.includes("중식");
    case "western":
      return food.tags.includes("양식");
    case "light":
      return food.tags.some((t) => ["가벼움", "가벼운", "건강", "간편"].includes(t));
    case "spicy":
      return food.tags.includes("매운맛");
    case "any":
    default:
      return true;
  }
}

const ONE_LINERS = [
  "오늘은 ‘잘 먹고 잘 버티기’가 목표.",
  "너무 정답 찾지 말고, 맛있는 쪽으로.",
  "지금 필요한 건 의지력이 아니라 한 끼.",
  "오늘의 운은 한 입에서 시작된다.",
  "가볍게 먹어도, 든든하게 먹어도 다 좋아.",
  "기분이 애매하면 따뜻한 걸로 가자.",
  "매콤한 한 방으로 리셋해도 괜찮아.",
  "오늘은 내 편을 들어주는 메뉴로.",
];

const TIPS = [
  "물을 한 컵 먼저 마시고 시작하면 과식 방지에 도움돼요.",
  "단짠 메뉴를 고르면, 채소/과일을 곁들여 밸런스를 맞춰보세요.",
  "국물 메뉴라면 맵기 조절을 미리 요청하면 만족도가 올라가요.",
  "배달이라면 ‘리뷰 많은 가게’보다 ‘최근 리뷰 좋은 가게’가 승률이 높아요.",
  "시간이 없으면, ‘단백질 + 탄수화물’ 조합만 맞춰도 충분합니다.",
  "기름진 메뉴를 골랐다면, 산뜻한 음료(차/탄산수)로 마무리해 보세요.",
];

function buildMeta(birthISO, today) {
  const [y, m, d] = birthISO.split("-").map((x) => Number(x));
  const zodiac = getZodiac(m, d);
  const season = getSeason(m);
  const days = ["일", "월", "화", "수", "목", "금", "토"];
  return { zodiac, season, dow: `${days[today.getDay()]}요일` };
}

function makeSeed({ birthISO, todayISO, preference, reroll }) {
  const base = `${birthISO}|${todayISO}|${preference}|reroll=${reroll}`;
  return hash32(base);
}

function recommend({ birthISO, preference, reroll }) {
  const today = new Date();
  const todayISO = toISODateLocal(today);
  const seed = makeSeed({ birthISO, todayISO, preference, reroll });
  const rng = makeRng(seed);

  const candidates = FOODS.filter((f) => preferenceFilter(preference, f));
  const pool = candidates.length ? candidates : FOODS;

  const food = pick(rng, pool);
  const oneLiner = pick(rng, ONE_LINERS);
  const tip = pick(rng, TIPS);
  const meta = buildMeta(birthISO, today);

  // Add a couple extra tags deterministically (chips)
  const tags = [...new Set(food.tags)];
  const extra = ["오늘의 추천", meta.zodiac, meta.season, meta.dow].filter(Boolean);
  const chips = [...extra, ...tags].slice(0, 7);

  return {
    today,
    todayISO,
    seed,
    meta,
    food,
    chips,
    oneLiner,
    tip,
  };
}

function setError(msg) {
  errorEl.textContent = msg || "";
}

function renderResult(r) {
  pillMetaEl.textContent = `${r.meta.zodiac} · ${r.meta.dow} · ${r.meta.season}`;
  todayTextEl.textContent = `오늘: ${formatKoreanDate(r.today)}`;
  foodNameEl.textContent = r.food.name;
  foodDescEl.textContent = r.food.desc;
  oneLinerEl.textContent = r.oneLiner;
  tipEl.textContent = r.tip;

  chipsEl.innerHTML = "";
  for (const t of r.chips) {
    const span = document.createElement("span");
    span.className = "chip";
    span.textContent = t;
    chipsEl.appendChild(span);
  }

  resultEl.classList.remove("hidden");
}

function loadHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x) => x && typeof x === "object");
  } catch {
    return [];
  }
}

function saveHistory(items) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

function pushHistory(entry) {
  const list = loadHistory();
  const next = [entry, ...list]
    .filter((x, idx, arr) => {
      // de-dupe by (todayISO, birthISO, preference, foodName)
      const key = `${x.todayISO}|${x.birthISO}|${x.preference}|${x.foodName}`;
      return idx === arr.findIndex((y) => `${y.todayISO}|${y.birthISO}|${y.preference}|${y.foodName}` === key);
    })
    .slice(0, HISTORY_MAX);
  saveHistory(next);
  renderHistory(next);
}

function renderHistory(list = loadHistory()) {
  historyListEl.innerHTML = "";
  if (!list.length) {
    const div = document.createElement("div");
    div.className = "empty";
    div.textContent = "아직 추천 기록이 없어요.";
    historyListEl.appendChild(div);
    return;
  }

  for (const item of list) {
    const row = document.createElement("div");
    row.className = "row";

    const left = document.createElement("div");
    left.className = "rowLeft";

    const title = document.createElement("div");
    title.className = "rowTitle";
    title.textContent = item.foodName;

    const meta = document.createElement("div");
    meta.className = "rowMeta";
    meta.textContent = `${item.todayISO} · 생년월일 ${item.birthISO}`;

    left.appendChild(title);
    left.appendChild(meta);

    const tag = document.createElement("div");
    tag.className = "rowTag";
    tag.textContent = preferenceLabel(item.preference);

    row.appendChild(left);
    row.appendChild(tag);

    historyListEl.appendChild(row);
  }
}

function preferenceLabel(p) {
  switch (p) {
    case "korean":
      return "한식";
    case "japanese":
      return "일식";
    case "chinese":
      return "중식";
    case "western":
      return "양식";
    case "light":
      return "가벼운";
    case "spicy":
      return "매운";
    case "any":
    default:
      return "상관없음";
  }
}

function setDefaultBirthdateHint() {
  // Optional: keep empty by default; if user previously used, restore it.
  try {
    const last = localStorage.getItem("food-reco-last-birthdate");
    const pref = localStorage.getItem("food-reco-last-preference");
    if (last) birthdateEl.value = last;
    if (pref) preferenceEl.value = pref;
  } catch {
    // ignore
  }
}

function rememberInputs(birthISO, preference) {
  try {
    localStorage.setItem("food-reco-last-birthdate", birthISO);
    localStorage.setItem("food-reco-last-preference", preference);
  } catch {
    // ignore
  }
}

function doRecommend({ reroll }) {
  const birthISO = birthdateEl.value;
  const preference = preferenceEl.value || "any";

  const msg = validateBirthdate(birthISO);
  if (msg) {
    setError(msg);
    resultEl.classList.add("hidden");
    btnReroll.disabled = true;
    return;
  }

  setError("");
  rememberInputs(birthISO, preference);

  const r = recommend({ birthISO, preference, reroll });
  renderResult(r);

  pushHistory({
    ts: Date.now(),
    todayISO: r.todayISO,
    birthISO,
    preference,
    foodName: r.food.name,
  });

  btnReroll.disabled = false;
}

formEl.addEventListener("submit", (e) => {
  e.preventDefault();
  rerollCount = 0;
  doRecommend({ reroll: rerollCount });
});

btnReroll.addEventListener("click", () => {
  rerollCount += 1;
  doRecommend({ reroll: rerollCount });
});

btnClear.addEventListener("click", () => {
  saveHistory([]);
  renderHistory([]);
});

// init
renderHistory();
setDefaultBirthdateHint();

