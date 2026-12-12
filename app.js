"use strict";

/* =========================================================================
 * 캠퍼스 마켓
 * ========================================================================= */

const API_URL        = "https://ha0k5cgo81.execute-api.ap-southeast-2.amazonaws.com/books";
const UPLOAD_URL_API = "https://ha0k5cgo81.execute-api.ap-southeast-2.amazonaws.com/upload-url";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/* ===========================================================
 * 데이터 계층
 * =========================================================== */

async function loadProducts() {
  const res = await fetch(API_URL);
  if (!res.ok) throw new Error(`목록 로딩 실패 (${res.status})`);
  const data = await res.json();
  return Array.isArray(data) ? data : (data.items ?? data.books ?? []);
}

async function saveProduct({ title, course, professor, price, imageUrl, description, sellerName, freeTimes, place }) {
  const payload = { title, course, price };
  if (professor)   payload.professor   = professor;
  if (imageUrl)    payload.imageUrl    = imageUrl;
  if (description) payload.description = description;
  if (sellerName)  payload.sellerName  = sellerName;
  if (freeTimes && freeTimes.length) payload.freeTimes = freeTimes;
  if (place)       payload.place       = place;

  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let msg = `등록 실패 (${res.status})`;
    try { const j = await res.json(); msg = j.message ?? j.error ?? msg; } catch { /**/ }
    throw new Error(msg);
  }
  return await res.json();
}

/* ===========================================================
 * 찜하기 — localStorage
 * =========================================================== */
const FAVORITES_KEY = "campus-market-favorites";

function loadFavorites() {
  try { return JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? "[]"); } catch { return []; }
}
function saveFavorites(ids) { localStorage.setItem(FAVORITES_KEY, JSON.stringify(ids)); }
function toggleFavorite(id) {
  const ids = loadFavorites();
  const idx = ids.indexOf(id);
  if (idx === -1) { ids.push(id); saveFavorites(ids); return true; }
  ids.splice(idx, 1); saveFavorites(ids); return false;
}
function isFavorite(id) { return loadFavorites().includes(id); }

/* ===========================================================
 * 프로필 — localStorage
 * =========================================================== */
const NICKNAME_KEY   = "campus-market-nickname";
const FREE_TIMES_KEY = "campus-market-free-times";

function loadNickname()  { return localStorage.getItem(NICKNAME_KEY) ?? ""; }
function saveNickname(n) { localStorage.setItem(NICKNAME_KEY, n); }

/**
 * 유효한 슬롯 형식: "월-09:00" 또는 "월-09:30"
 */
function isValidTimeSlot(s) {
  return typeof s === "string" && /^[월화수목금]-\d{2}:(00|30)$/.test(s);
}

function loadMyFreeTimes() {
  try {
    return JSON.parse(localStorage.getItem(FREE_TIMES_KEY) ?? "[]").filter(isValidTimeSlot);
  } catch { return []; }
}
function saveMyFreeTimes(arr) { localStorage.setItem(FREE_TIMES_KEY, JSON.stringify(arr)); }

/* ===========================================================
 * 수강 과목 — localStorage
 * =========================================================== */
const MY_COURSES_KEY = "campus-market-mycourses";

function loadMyCourses() {
  try { return JSON.parse(localStorage.getItem(MY_COURSES_KEY) ?? "[]"); }
  catch { return []; }
}
function saveMyCourses(list) { localStorage.setItem(MY_COURSES_KEY, JSON.stringify(list)); }
function addMyCourse(name) {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return false;
  const list = loadMyCourses();
  if (list.includes(trimmed)) return false;
  list.push(trimmed);
  saveMyCourses(list);
  return true;
}
function removeMyCourse(name) {
  saveMyCourses(loadMyCourses().filter((c) => c !== name));
}

/* ===========================================================
 * 화면 전환
 * =========================================================== */
const views = {
  list:    document.getElementById("listView"),
  form:    document.getElementById("formView"),
  detail:  document.getElementById("detailView"),
  profile: document.getElementById("profileView"),
};
function showView(name) {
  Object.keys(views).forEach((k) => { views[k].hidden = k !== name; });
  window.scrollTo(0, 0);
}

/* ===========================================================
 * 유틸
 * =========================================================== */
function formatPrice(v) { return Number(v).toLocaleString("ko-KR") + "원"; }

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

async function uploadImage(file) {
  const res = await fetch(UPLOAD_URL_API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contentType: file.type }),
  });
  if (!res.ok) throw new Error(`업로드 주소 발급 실패 (${res.status})`);
  const { uploadUrl, imageUrl } = await res.json();
  if (!uploadUrl || !imageUrl) throw new Error("업로드 주소를 받지 못했습니다.");
  const put = await fetch(uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
  if (!put.ok) throw new Error(`사진 업로드 실패 (${put.status})`);
  return imageUrl;
}

function buildImageHtml(product, cls) {
  const svgIcon = `<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#b0b8c8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>`;
  const fallback = `<div class="img-fallback ${cls}">${svgIcon}<span class="img-fallback-label">사진 없음</span></div>`;
  if (!product.imageUrl) return fallback;
  const fb = fallback.replace(/"/g, "&quot;");
  return `<img class="${cls}" src="${escapeHtml(product.imageUrl)}" alt="${escapeHtml(product.title)}" onerror="this.outerHTML='${fb}'" />`;
}

/* ===========================================================
 * 공강 유틸 — 30분 단위
 * =========================================================== */
const DAYS = ["월", "화", "수", "목", "금"];

function timeToMin(t) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
function minToTime(m) {
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${m % 60 === 0 ? "00" : "30"}`;
}

function formatFreeTimes(freeTimes) {
  if (!freeTimes || !freeTimes.length) return "";
  const valid = freeTimes.filter(isValidTimeSlot);
  if (!valid.length) return "";

  const map = new Map();
  valid.forEach((s) => {
    const [day, time] = s.split("-");
    if (!map.has(day)) map.set(day, []);
    map.get(day).push(timeToMin(time));
  });

  const parts = [];
  DAYS.filter((d) => map.has(d)).forEach((day) => {
    const mins = [...new Set(map.get(day))].sort((a, b) => a - b);
    const groups = [];
    let start = mins[0], prev = mins[0];
    for (let i = 1; i < mins.length; i++) {
      if (mins[i] === prev + 30) { prev = mins[i]; }
      else { groups.push([start, prev]); start = prev = mins[i]; }
    }
    groups.push([start, prev]);
    groups.forEach(([s, e]) => {
      parts.push(`${day} ${minToTime(s)}~${minToTime(e + 30)}`);
    });
  });
  return parts.join(", ");
}

/* ===========================================================
 * 거래 가능 여부 — 현재 시각과 내 공강 · 판매자 공강 비교
 * =========================================================== */
const EV_HOURS = [9,10,11,12,13,14,15,16,17,18,19,20];

/** 현재 요일·시각 슬롯 키. 주말이면 null. */
function nowSlotKey() {
  const now = new Date();
  const dow = now.getDay();
  if (dow === 0 || dow === 6) return null;
  const day  = DAYS[dow - 1];
  const hour = String(now.getHours()).padStart(2, "0");
  const min  = now.getMinutes() < 30 ? "00" : "30";
  return `${day}-${hour}:${min}`;
}

/** 오늘 현재 시각 이후 남은 슬롯 목록 */
function todayRemainingSlots() {
  const now = new Date();
  const dow = now.getDay();
  if (dow === 0 || dow === 6) return [];
  const day     = DAYS[dow - 1];
  const curMins = now.getHours() * 60 + now.getMinutes();
  const slots   = [];
  EV_HOURS.forEach((h) => {
    ["00", "30"].forEach((m) => {
      if (h * 60 + Number(m) > curMins) {
        slots.push(`${day}-${String(h).padStart(2,"0")}:${m}`);
      }
    });
  });
  return slots;
}

/** 카드 배지용 거래 가능 정보를 반환. 없으면 null. */
function getAvailabilityBadge(product) {
  const myTimes     = loadMyFreeTimes();
  const sellerTimes = (product.freeTimes ?? []).filter(isValidTimeSlot);
  if (!myTimes.length || !sellerTimes.length) return null;

  const curSlot = nowSlotKey();
  if (curSlot && myTimes.includes(curSlot) && sellerTimes.includes(curSlot)) {
    return { type: "now", label: "🟢 지금 거래 가능" };
  }

  const overlap = todayRemainingSlots().find(
    (s) => myTimes.includes(s) && sellerTimes.includes(s)
  );
  if (overlap) {
    return { type: "today", label: `오늘 ${overlap.split("-")[1]} 가능` };
  }
  return null;
}

/** 지금거래가능 탭 필터용 */
function isAvailableNow(product) {
  const myTimes     = loadMyFreeTimes();
  const sellerTimes = (product.freeTimes ?? []).filter(isValidTimeSlot);
  if (!myTimes.length || !sellerTimes.length) return false;
  const cur = nowSlotKey();
  return !!(cur && myTimes.includes(cur) && sellerTimes.includes(cur));
}

/* ===========================================================
 * 토스트 알림
 * =========================================================== */
let _toastTimer = null;
function showToast(msg, duration = 2000) {
  const el = document.getElementById("toastMsg");
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  el.classList.add("toast-visible");
  if (_toastTimer) clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => {
    el.classList.remove("toast-visible");
    setTimeout(() => { el.hidden = true; }, 300);
  }, duration);
}

/* ===========================================================
 * 화면 1 — 목록
 * =========================================================== */
const productGrid   = document.getElementById("productGrid");
const emptyListMsg  = document.getElementById("emptyListMsg");
const subjectGroups = document.getElementById("subjectGroups");
const searchInput   = document.getElementById("searchInput");

let currentTab     = "전체";
let searchKeyword  = "";
let cachedProducts = [];
let renderSeq = 0;

function matchesSearch(p) {
  if (!searchKeyword) return true;
  const kw = searchKeyword.toLowerCase();
  // title, course, professor, description, sellerName, place 모두 검색
  const haystack = [p.title, p.course, p.professor, p.description, p.sellerName, p.place]
    .filter(Boolean).join(" ").toLowerCase();
  return haystack.includes(kw);
}

function filterProducts(all) {
  let list = all;
  if      (currentTab === "교재")     list = list.filter((p) => p.course);
  else if (currentTab === "자취용품") list = list.filter((p) => !p.course);
  else if (currentTab === "찜목록")   list = list.filter((p) => isFavorite(p.id));
  return list.filter(matchesSearch);
}

const CATEGORY_EMOJI = { "교재": "📚", "자취용품": "🏠" };

function buildBadgesHtml(product) {
  const badges = [];
  if (product.category) {
    const emoji = CATEGORY_EMOJI[product.category] ?? "";
    badges.push(`<span class="badge badge-category">${emoji} ${escapeHtml(product.category)}</span>`);
  }
  if (product.condition) {
    badges.push(`<span class="badge badge-condition">${escapeHtml(product.condition)}</span>`);
  }
  return badges.length ? `<div class="card-badges">${badges.join("")}</div>` : "";
}

function createCard(product) {
  const card = document.createElement("div");
  card.className = "product-card";
  card.setAttribute("role", "button");
  card.tabIndex = 0;

  const fav        = isFavorite(product.id);
  const courseLine = product.course ? `<div class="card-subject">${escapeHtml(product.course)}</div>` : "";
  const badgesHtml = buildBadgesHtml(product);
  const placeLine  = product.place  ? `<div class="card-place">📍 ${escapeHtml(product.place)}</div>` : "";

  card.innerHTML = `
    <div class="card-image">
      ${buildImageHtml(product, "card-img")}
      <button type="button" class="fav-btn ${fav ? "is-fav" : ""}"
              aria-label="찜하기" aria-pressed="${fav}">${fav ? "♥" : "♡"}</button>
    </div>
    <div class="card-body">
      ${badgesHtml}
      <div class="card-title">${escapeHtml(product.title)}</div>
      ${courseLine}
      ${placeLine}
      <div class="card-price">${formatPrice(product.price)}</div>
    </div>`;

  const favBtn = card.querySelector(".fav-btn");
  favBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const now = toggleFavorite(product.id);
    favBtn.classList.toggle("is-fav", now);
    favBtn.textContent = now ? "♥" : "♡";
    favBtn.setAttribute("aria-pressed", String(now));
    // 하트 bounce 애니메이션
    favBtn.classList.remove("fav-bounce");
    void favBtn.offsetWidth;
    favBtn.classList.add("fav-bounce");
    if (currentTab === "찜목록" && !now) renderList();
  });

  const open = () => showDetail(product.id);
  card.addEventListener("click", open);
  card.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
  });
  return card;
}

async function renderList(forceReload = false) {
  const seq = ++renderSeq;

  productGrid.innerHTML   = "";
  subjectGroups.innerHTML = "";
  emptyListMsg.hidden     = true;

  if (forceReload || !cachedProducts.length) {
    try {
      const fetched = await loadProducts();
      if (seq !== renderSeq) return;
      cachedProducts = fetched;
    } catch (err) {
      if (seq !== renderSeq) return;
      productGrid.hidden    = false;
      subjectGroups.hidden  = true;
      productGrid.innerHTML =
        `<p class="empty-msg" style="color:var(--color-danger)">목록을 불러오지 못했습니다.<br>${escapeHtml(err.message)}</p>`;
      updateCountBadge(0);
      return;
    }
  }

  // 내 수업 교재 추천 배너
  renderMyCourseBanner(cachedProducts);

  const list = filterProducts(cachedProducts);
  updateCountBadge(list.length);

  productGrid.hidden   = false;
  subjectGroups.hidden = true;

  if (!list.length) {
    emptyListMsg.hidden      = false;
    emptyListMsg.textContent =
      searchKeyword           ? "검색 결과가 없어요" :
      currentTab === "찜목록" ? "찜한 상품이 없어요" : "등록된 상품이 없습니다.";
    return;
  }

  list.forEach((p) => productGrid.appendChild(createCard(p)));
}

function updateCountBadge(count) {
  const title = document.querySelector("#listView .view-title");
  if (!title) return;
  const existing = title.querySelector(".count-badge");
  if (existing) existing.remove();
  const badge = document.createElement("span");
  badge.className   = "count-badge";
  badge.textContent = `(${count}개)`;
  title.appendChild(badge);
}

function renderSubjectGroups(books) {
  if (!books.length) {
    emptyListMsg.hidden      = false;
    emptyListMsg.textContent = searchKeyword ? "검색 결과가 없어요" : "등록된 교재가 없어요";
    return;
  }
  const groups = new Map();
  books.forEach((b) => {
    const key = b.course || "기타";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(b);
  });
  groups.forEach((items, label) => {
    const sec = document.createElement("div");
    sec.className = "subject-group";
    const h = document.createElement("h3");
    h.className   = "subject-heading";
    h.textContent = `${label} (${items.length}권)`;
    const grid = document.createElement("div");
    grid.className = "product-grid";
    items.forEach((b) => grid.appendChild(createCard(b)));
    sec.appendChild(h);
    sec.appendChild(grid);
    subjectGroups.appendChild(sec);
  });
}

/* ===========================================================
 * 내 수업 교재 추천 배너
 * =========================================================== */
function renderMyCourseBanner(allProducts) {
  const banner = document.getElementById("myCourseBanner");
  if (!banner) return;
  const myCourses = loadMyCourses();

  if (!myCourses.length) {
    banner.hidden = false;
    banner.innerHTML = `
      <div class="course-banner-empty">
        <span>📚 프로필에서 수강 과목을 추가하면 내 수업 교재를 찾아 드려요</span>
        <button type="button" class="btn btn-ghost btn-sm" id="goToProfileFromBanner">프로필 가기 →</button>
      </div>`;
    document.getElementById("goToProfileFromBanner")?.addEventListener("click", openProfile);
    return;
  }

  const matched = allProducts.filter((p) =>
    p.course && myCourses.some((c) =>
      p.course.toLowerCase().includes(c.toLowerCase()) ||
      c.toLowerCase().includes(p.course.toLowerCase())
    )
  );

  if (!matched.length) {
    banner.hidden = true;
    return;
  }

  banner.hidden = false;
  banner.innerHTML = `
    <div class="course-banner-header">
      <span class="course-banner-title">📚 내 수업 교재가 ${matched.length}권 올라와 있어요!</span>
    </div>
    <div class="course-scroll-row" id="courseScrollRow"></div>`;

  const row = document.getElementById("courseScrollRow");
  matched.forEach((p) => {
    const card = createCard(p);
    card.classList.add("course-mini-card");
    row.appendChild(card);
  });
}

/* ===========================================================
 * 에브리타임형 시간표
 * =========================================================== */

/**
 * 에브리타임 형태 시간표 렌더링
 */
function buildEvTimetable(container, selected, sellerSlots, overlapSlots, readonly) {
  container.innerHTML = "";

  const selSet     = new Set(selected     ?? []);
  const sellerSet  = new Set(sellerSlots  ?? []);
  const overlapSet = new Set(overlapSlots ?? []);

  /* ---- 헤더 행 ---- */
  const header = document.createElement("div");
  header.className = "ev-header";
  header.innerHTML = `<div class="ev-time-col"></div>` +
    DAYS.map((d) => `<div class="ev-day-cell">${d}</div>`).join("");
  container.appendChild(header);

  /* ---- 시간 행 ---- */
  EV_HOURS.forEach((hour) => {
    const row = document.createElement("div");
    row.className = "ev-row";

    const timeLabel = document.createElement("div");
    timeLabel.className = "ev-time-col";
    timeLabel.innerHTML = `<span class="ev-time-label">${hour}</span>`;
    row.appendChild(timeLabel);

    DAYS.forEach((day) => {
      const cell = document.createElement("div");
      cell.className = "ev-day-col";

      ["00", "30"].forEach((min) => {
        const key   = `${day}-${String(hour).padStart(2,"0")}:${min}`;
        const half  = document.createElement("div");
        half.className  = "ev-half";
        half.dataset.key = key;

        if (overlapSet.has(key))  half.classList.add("ev-overlap");
        else if (sellerSet.has(key)) half.classList.add("ev-seller");
        else if (selSet.has(key)) half.classList.add("ev-mine");

        if (min === "30") half.classList.add("ev-half-bottom");

        cell.appendChild(half);
      });

      row.appendChild(cell);
    });

    container.appendChild(row);
  });

  if (!readonly) refreshBlockLabels(container, selSet);

  if (readonly) return;

  /* ---- 드래그 선택 ---- */
  let dragging    = false;
  let dragAction  = null;

  function applySlot(key) {
    if (!key) return;
    const times = loadMyFreeTimes();
    if (dragAction === "add" && !times.includes(key)) {
      times.push(key);
      saveMyFreeTimes(times);
      selSet.add(key);
    } else if (dragAction === "remove" && times.includes(key)) {
      times.splice(times.indexOf(key), 1);
      saveMyFreeTimes(times);
      selSet.delete(key);
    }
    const half = container.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if (half) {
      half.classList.toggle("ev-mine", selSet.has(key));
    }
  }

  container.addEventListener("pointerdown", (e) => {
    const half = e.target.closest(".ev-half");
    if (!half) return;
    e.preventDefault();
    dragging   = true;
    dragAction = selSet.has(half.dataset.key) ? "remove" : "add";
    applySlot(half.dataset.key);
    container.setPointerCapture(e.pointerId);
  });

  container.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const half = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".ev-half");
    if (half) applySlot(half.dataset.key);
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging   = false;
    dragAction = null;
    refreshBlockLabels(container, selSet);
  };
  container.addEventListener("pointerup",     endDrag);
  container.addEventListener("pointercancel", endDrag);
}

function refreshBlockLabels(container, selSet) {
  container.querySelectorAll(".ev-half").forEach((h) => {
    h.classList.remove("ev-block-top", "ev-block-mid", "ev-block-bot", "ev-block-single");
    h.removeAttribute("data-free-label");
  });

  DAYS.forEach((day) => {
    const allKeys = [];
    EV_HOURS.forEach((h) => {
      allKeys.push(`${day}-${String(h).padStart(2,"0")}:00`);
      allKeys.push(`${day}-${String(h).padStart(2,"0")}:30`);
    });

    let inBlock = false;
    let blockEls = [];

    const flush = () => {
      if (!blockEls.length) return;
      if (blockEls.length === 1) {
        blockEls[0].classList.add("ev-block-single");
      } else {
        blockEls[0].classList.add("ev-block-top");
        for (let i = 1; i < blockEls.length - 1; i++) blockEls[i].classList.add("ev-block-mid");
        blockEls[blockEls.length - 1].classList.add("ev-block-bot");
      }
      blockEls = [];
    };

    allKeys.forEach((key) => {
      const el = container.querySelector(`[data-key="${CSS.escape(key)}"]`);
      if (!el) return;
      if (selSet.has(key)) {
        inBlock = true;
        blockEls.push(el);
      } else {
        if (inBlock) flush();
        inBlock = false;
      }
    });
    if (inBlock) flush();
  });
}

function flushBlockNoLabel(blockEls) {
  if (!blockEls.length) return;
  if (blockEls.length === 1) {
    blockEls[0].classList.add("ev-block-single");
  } else {
    blockEls[0].classList.add("ev-block-top");
    for (let i = 1; i < blockEls.length - 1; i++) blockEls[i].classList.add("ev-block-mid");
    blockEls[blockEls.length - 1].classList.add("ev-block-bot");
  }
}

/* ===========================================================
 * 화면 3 — 상품 상세
 * =========================================================== */
const detailContent = document.getElementById("detailContent");

function buildFreeTimeMatchSection(product) {
  const sellerTimes  = (product.freeTimes ?? []).filter(isValidTimeSlot);
  const myTimes      = loadMyFreeTimes();

  if (!sellerTimes.length) {
    return `<div class="free-time-block">
      <h4 class="free-time-title">🕐 공강 매칭</h4>
      <p class="free-time-none">판매자가 공강 시간을 등록하지 않았어요.</p>
    </div>`;
  }

  const overlap = sellerTimes.filter((t) => myTimes.includes(t));
  const place   = product.place ?? "";

  function getSegments(slots) {
    const map = new Map();
    slots.filter(isValidTimeSlot).forEach((s) => {
      const [day, time] = s.split("-");
      if (!map.has(day)) map.set(day, []);
      map.get(day).push(timeToMin(time));
    });
    const segs = [];
    DAYS.filter((d) => map.has(d)).forEach((day) => {
      const mins = [...new Set(map.get(day))].sort((a, b) => a - b);
      let start = mins[0], prev = mins[0];
      for (let i = 1; i < mins.length; i++) {
        if (mins[i] === prev + 30) { prev = mins[i]; }
        else { segs.push({ day, start, end: prev + 30 }); start = prev = mins[i]; }
      }
      segs.push({ day, start, end: prev + 30 });
    });
    return segs;
  }

  const legendHtml = `<div class="ft-legend">
    <span class="ft-legend-dot ft-legend-seller"></span>판매자 공강
    <span class="ft-legend-dot ft-legend-mine"></span>내 공강
    <span class="ft-legend-dot ft-legend-overlap"></span>거래 가능
  </div>`;

  let summaryHtml = "";
  if (overlap.length) {
    const segs = getSegments(overlap).sort((a, b) => (b.end - b.start) - (a.end - a.start));
    const top3 = segs.slice(0, 3).map((s) =>
      `${s.day} ${minToTime(s.start)}~${minToTime(s.end)}`
    );
    const restCount = segs.length - top3.length;
    const restStr   = restCount > 0
      ? ` <span class="ft-rest">외 ${restCount}개</span> <button type="button" class="ft-toggle-btn" id="ftToggleBtn">전체 보기</button>`
      : "";
    const allStr = segs.map((s) => `${s.day} ${minToTime(s.start)}~${minToTime(s.end)}`).join(", ");

    const meetHtml = place
      ? `<p class="free-time-meet">📍 ${escapeHtml(top3[0])}에 <strong>${escapeHtml(place)}</strong>에서 만나면 좋아요!</p>`
      : "";

    summaryHtml = `
      <div class="free-time-match">
        🤝 거래 가능: <strong>${top3.join(", ")}</strong>${restStr}
        <div class="ft-all" id="ftAll" hidden>${escapeHtml(allStr)}</div>
      </div>
      ${meetHtml}`;
  } else {
    summaryHtml = `<div class="free-time-no-match">겹치는 공강이 없어요. 연락해서 시간을 정해 보세요.</div>`;
  }

  return `<div class="free-time-block">
    <h4 class="free-time-title">🕐 공강 매칭</h4>
    ${legendHtml}
    <div class="ev-timetable ev-timetable-sm" id="detailTimetable"></div>
    ${summaryHtml}
  </div>`;
}

async function showDetail(id) {
  let product = cachedProducts.find((p) => p.id === id);
  if (!product) {
    try { cachedProducts = await loadProducts(); } catch { return; }
    product = cachedProducts.find((p) => p.id === id);
  }
  if (!product) return;

  const fav          = isFavorite(product.id);
  const sellerRow    = product.sellerName
    ? `<div class="detail-row"><dt>판매자</dt><dd>${escapeHtml(product.sellerName)}</dd></div>` : "";
  const courseRow    = product.course
    ? `<div class="detail-row"><dt>과목명</dt><dd>${escapeHtml(product.course)}</dd></div>` : "";
  const professorRow = product.professor
    ? `<div class="detail-row"><dt>교수명</dt><dd>${escapeHtml(product.professor)}</dd></div>` : "";
  const placeRow     = product.place
    ? `<div class="detail-row"><dt>거래 장소</dt><dd>📍 ${escapeHtml(product.place)}</dd></div>` : "";
  const hasDesc  = product.description && String(product.description).trim();
  const descHtml = hasDesc
    ? escapeHtml(product.description)
    : "<span class='detail-desc-empty'>작성된 설명이 없어요</span>";

  detailContent.innerHTML = `
    <div class="detail-image">
      ${buildImageHtml(product, "detail-img")}
      <button type="button" class="fav-btn fav-btn-lg ${fav ? "is-fav" : ""}"
              id="detailFavBtn" aria-label="찜하기" aria-pressed="${fav}">${fav ? "♥" : "♡"}</button>
    </div>
    <h3 class="detail-title">${escapeHtml(product.title)}</h3>
    <div class="detail-price">${formatPrice(product.price)}</div>
    <dl class="detail-meta">
      ${sellerRow}${courseRow}${professorRow}${placeRow}
    </dl>
    <div class="detail-description">
      <h4 class="detail-desc-title">상품 설명</h4>
      <p class="detail-desc-body">${descHtml}</p>
    </div>
    ${buildFreeTimeMatchSection(product)}
    <div class="safety-tip">🔒 안전 거래 팁: 교내 사람이 많은 공개 장소에서, 낮 시간에 직접 만나 확인하고 거래하세요.</div>`;

  const detailTt = document.getElementById("detailTimetable");
  if (detailTt) {
    const sellerTimes  = (product.freeTimes ?? []).filter(isValidTimeSlot);
    const myTimes      = loadMyFreeTimes();
    const overlap      = sellerTimes.filter((t) => myTimes.includes(t));
    if (sellerTimes.length) {
      buildEvTimetable(detailTt, [], sellerTimes, overlap, true);
    }
  }

  const ftToggleBtn = document.getElementById("ftToggleBtn");
  const ftAll       = document.getElementById("ftAll");
  if (ftToggleBtn && ftAll) {
    ftToggleBtn.addEventListener("click", () => {
      const expanded = !ftAll.hidden;
      ftAll.hidden        = expanded;
      ftToggleBtn.textContent = expanded ? "전체 보기" : "접기";
    });
  }

  document.getElementById("detailFavBtn").addEventListener("click", () => {
    const now = toggleFavorite(product.id);
    const btn = document.getElementById("detailFavBtn");
    btn.classList.toggle("is-fav", now);
    btn.textContent = now ? "♥" : "♡";
    btn.setAttribute("aria-pressed", String(now));
    btn.classList.remove("fav-bounce");
    void btn.offsetWidth;
    btn.classList.add("fav-bounce");
  });

  showView("detail");
}

/* ===========================================================
 * 화면 2 — 상품 등록
 * =========================================================== */
const productForm     = document.getElementById("productForm");
const formAlert       = document.getElementById("formAlert");
const priceInput      = document.getElementById("priceInput");
const imageInput      = document.getElementById("imageInput");
const imagePreview    = document.getElementById("imagePreview");
const imagePreviewImg = document.getElementById("imagePreviewImg");
const subjectInput    = document.getElementById("subjectInput");

let selectedImageFile = null;

priceInput.addEventListener("input", () => {
  priceInput.value = priceInput.value.replace(/[^0-9]/g, "");
});

imageInput.addEventListener("change", () => {
  const file = imageInput.files?.[0];
  if (!file) { selectedImageFile = null; imagePreview.hidden = true; imagePreviewImg.removeAttribute("src"); return; }
  if (file.size > MAX_IMAGE_BYTES) {
    showFormAlert("사진은 5MB 이하로 올려 주세요");
    selectedImageFile = null; imageInput.value = ""; imagePreview.hidden = true; imagePreviewImg.removeAttribute("src");
    return;
  }
  hideFormAlert();
  selectedImageFile = file;
  const reader = new FileReader();
  reader.onload = () => { imagePreviewImg.src = String(reader.result); imagePreview.hidden = false; };
  reader.readAsDataURL(file);
});

function showFormAlert(msg) { formAlert.textContent = msg; formAlert.hidden = false; }
function hideFormAlert()     { formAlert.hidden = true; formAlert.textContent = ""; }

function openForm() {
  if (!loadNickname()) {
    alert("상품을 등록하려면 먼저 닉네임을 설정해 주세요.\n프로필 화면으로 이동합니다.");
    openProfile();
    return;
  }
  productForm.reset();
  hideFormAlert();
  selectedImageFile = null;
  imagePreview.hidden = true;
  imagePreviewImg.removeAttribute("src");
  showView("form");
}

productForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const title       = document.getElementById("titleInput").value.trim();
  const price       = priceInput.value.trim();
  const course      = subjectInput.value.trim();
  const professor   = document.getElementById("professorInput").value.trim();
  const description = document.getElementById("descriptionInput").value.trim();
  const place       = document.getElementById("placeInput").value;
  const sellerName  = loadNickname();
  const freeTimes   = loadMyFreeTimes();

  if (!title && !price) { showFormAlert("제목과 가격을 입력해 주세요."); return; }
  if (!title)            { showFormAlert("제목을 입력해 주세요."); return; }
  if (!price)            { showFormAlert("가격을 입력해 주세요."); return; }
  if (selectedImageFile && selectedImageFile.size > MAX_IMAGE_BYTES) { showFormAlert("사진은 5MB 이하로 올려 주세요"); return; }

  hideFormAlert();
  const submitBtn = productForm.querySelector('[type="submit"]');
  submitBtn.disabled = true; submitBtn.textContent = "등록 중…";

  try {
    let imageUrl;
    if (selectedImageFile) imageUrl = await uploadImage(selectedImageFile);
    await saveProduct({ title, course, professor, price: Number(price), imageUrl, description, sellerName, freeTimes, place });
  } catch (err) {
    showFormAlert(`등록에 실패했습니다: ${escapeHtml(err.message)}`);
    submitBtn.disabled = false; submitBtn.textContent = "등록하기";
    return;
  }

  selectedImageFile = null;
  submitBtn.disabled = false; submitBtn.textContent = "등록하기";
  await renderList(true);
  showView("list");
  showToast("✅ 등록 완료!");
});

/* ===========================================================
 * 화면 4 — 프로필
 * =========================================================== */
const nicknameInput    = document.getElementById("nicknameInput");
const saveNicknameBtn  = document.getElementById("saveNicknameBtn");
const nicknameSavedMsg = document.getElementById("nicknameSavedMsg");
const freeTimeTableEl  = document.getElementById("freeTimeTable");
const myProductGrid    = document.getElementById("myProductGrid");
const myProductEmpty   = document.getElementById("myProductEmpty");
const headerNickname   = document.getElementById("headerNickname");

function updateHeaderNickname() {
  const n = loadNickname();
  if (headerNickname) headerNickname.textContent = n ? `${n}님` : "";
}

function renderTimetable() {
  const selected = loadMyFreeTimes();
  buildEvTimetable(freeTimeTableEl, selected, null, null, false);
}

async function renderMyProducts() {
  myProductGrid.innerHTML = "";
  myProductEmpty.hidden   = true;
  const nickname = loadNickname();
  if (!nickname) { myProductEmpty.hidden = false; return; }
  let all;
  try { all = await loadProducts(); cachedProducts = all; }
  catch { myProductEmpty.hidden = false; return; }
  const mine = all.filter((p) => p.sellerName === nickname);
  if (!mine.length) { myProductEmpty.hidden = false; return; }
  mine.forEach((p) => myProductGrid.appendChild(createCard(p)));
}

function renderCourseTagList() {
  const tagList = document.getElementById("courseTagList");
  if (!tagList) return;
  const courses = loadMyCourses();
  if (!courses.length) {
    tagList.innerHTML = `<span class="course-tag-empty">아직 추가된 과목이 없어요</span>`;
    return;
  }
  tagList.innerHTML = courses.map((c) =>
    `<span class="course-tag">${escapeHtml(c)}<button type="button" class="course-tag-remove" data-course="${escapeHtml(c)}" aria-label="${escapeHtml(c)} 삭제">✕</button></span>`
  ).join("");
  tagList.querySelectorAll(".course-tag-remove").forEach((btn) => {
    btn.addEventListener("click", () => {
      removeMyCourse(btn.dataset.course);
      renderCourseTagList();
    });
  });
}

function openProfile() {
  const nickname     = loadNickname();
  const profileTitle = document.querySelector("#profileView .view-title");
  if (profileTitle) profileTitle.childNodes[0].textContent = nickname ? "내 프로필" : "프로필 설정";
  nicknameInput.value     = nickname;
  nicknameSavedMsg.hidden = true;
  renderTimetable();
  renderCourseTagList();
  renderMyProducts();
  showView("profile");
}

saveNicknameBtn.addEventListener("click", () => {
  const val = nicknameInput.value.trim();
  if (!val) { nicknameInput.focus(); return; }
  saveNickname(val);
  updateHeaderNickname();
  const profileTitle = document.querySelector("#profileView .view-title");
  if (profileTitle) profileTitle.childNodes[0].textContent = "내 프로필";
  nicknameSavedMsg.hidden = false;
  setTimeout(() => { nicknameSavedMsg.hidden = true; }, 2000);
});

// 수강 과목 추가
document.getElementById("addCourseBtn")?.addEventListener("click", () => {
  const inp = document.getElementById("courseTagInput");
  if (inp && addMyCourse(inp.value)) { inp.value = ""; renderCourseTagList(); }
});
document.getElementById("courseTagInput")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    if (addMyCourse(e.target.value)) { e.target.value = ""; renderCourseTagList(); }
  }
});

/* ===========================================================
 * 이벤트 바인딩
 * =========================================================== */
document.getElementById("goToFormBtn").addEventListener("click", openForm);
const goToFormBtn2 = document.getElementById("goToFormBtn2");
if (goToFormBtn2) goToFormBtn2.addEventListener("click", openForm);

document.getElementById("profileBtn").addEventListener("click", openProfile);

document.getElementById("homeBtn").addEventListener("click", () => {
  showView("list");
  renderList(true);
});

document.getElementById("tabBar").addEventListener("click", (e) => {
  const tab = e.target.closest(".tab");
  if (!tab) return;
  currentTab = tab.dataset.tab;
  document.querySelectorAll("#tabBar .tab").forEach((t) => t.classList.remove("active"));
  tab.classList.add("active");
  renderList(false);
});

/* ---- 검색: 한글 조합 완성 후에만 renderList, 연쇄 호출 방지 ---- */
let isComposing = false;
searchInput.addEventListener("compositionstart", () => { isComposing = true; });
searchInput.addEventListener("compositionend",   () => {
  isComposing      = false;
  searchKeyword    = searchInput.value.trim();
  renderList(false);
});
searchInput.addEventListener("input", () => {
  if (isComposing) return;
  searchKeyword = searchInput.value.trim();
  renderList(false);
});
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    searchKeyword = searchInput.value.trim();
    renderList(false);
  }
});

document.querySelectorAll('[data-action="back-to-list"]').forEach((btn) => {
  btn.addEventListener("click", () => showView("list"));
});

/* ===========================================================
 * 초기 실행
 * =========================================================== */
const ONBOARDING_KEY     = "campus-market-onboarding-dismissed";
const onboardingBanner   = document.getElementById("onboardingBanner");
const onboardingCloseBtn = document.getElementById("onboardingCloseBtn");

if (onboardingBanner && localStorage.getItem(ONBOARDING_KEY)) onboardingBanner.hidden = true;
if (onboardingCloseBtn) {
  onboardingCloseBtn.addEventListener("click", () => {
    if (onboardingBanner) onboardingBanner.hidden = true;
    localStorage.setItem(ONBOARDING_KEY, "1");
  });
}

updateHeaderNickname();
renderList(true);
showView("list");

/* ---- 히어로 검색창 동기화 ---- */
const heroSearchInput = document.getElementById("heroSearchInput");
if (heroSearchInput) {
  let heroComposing = false;
  heroSearchInput.addEventListener("compositionstart", () => { heroComposing = true; });
  heroSearchInput.addEventListener("compositionend",   () => {
    heroComposing     = false;
    searchInput.value = heroSearchInput.value;
    searchKeyword     = heroSearchInput.value.trim();
    renderList(false);
  });
  heroSearchInput.addEventListener("input", () => {
    if (heroComposing) return;
    searchInput.value = heroSearchInput.value;
    searchKeyword     = heroSearchInput.value.trim();
    renderList(false);
  });
  heroSearchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      searchInput.value = heroSearchInput.value;
      searchKeyword     = heroSearchInput.value.trim();
      renderList(false);
    }
  });
  // 헤더 searchInput → 히어로 동기화 (역방향, renderList는 호출하지 않음)
  searchInput.addEventListener("input", () => {
    heroSearchInput.value = searchInput.value;
  });
}
