"use strict";

/* =========================================================================
 * 캠퍼스 마켓
 *
 * API
 *   GET  /books  → 상품 목록
 *   POST /books  → 상품 등록 (title, course, professor?, price, imageUrl?,
 *                              description?, sellerName?, freeTimes?)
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

/** POST /books — professor와 sellerName을 각각 독립된 필드로 전송 */
async function saveProduct({ title, course, professor, price, imageUrl, description, sellerName, freeTimes }) {
  const payload = { title, course, price };
  if (professor)   payload.professor   = professor;   // 교수명 (교재 전용)
  if (imageUrl)    payload.imageUrl    = imageUrl;
  if (description) payload.description = description;
  if (sellerName)  payload.sellerName  = sellerName;  // 항상 닉네임
  if (freeTimes && freeTimes.length) payload.freeTimes = freeTimes;

  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let msg = `등록 실패 (${res.status})`;
    try { const j = await res.json(); msg = j.message ?? j.error ?? msg; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return await res.json();
}

/* ===========================================================
 * 찜하기 — localStorage
 * =========================================================== */
const FAVORITES_KEY = "campus-market-favorites";

function loadFavorites() {
  try { return JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? "[]"); }
  catch { return []; }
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

function loadNickname()    { return localStorage.getItem(NICKNAME_KEY) ?? ""; }
function saveNickname(n)   { localStorage.setItem(NICKNAME_KEY, n); }

/**
 * 공강 시간 로드 — "화-HH:MM" 형식만 반환.
 * 예전 "화-3" 같은 교시 형식은 무시한다.
 */
function loadMyFreeTimes() {
  try {
    const all = JSON.parse(localStorage.getItem(FREE_TIMES_KEY) ?? "[]");
    return all.filter(isValidTimeSlot);
  } catch { return []; }
}
function saveMyFreeTimes(arr) { localStorage.setItem(FREE_TIMES_KEY, JSON.stringify(arr)); }

/** "월-09:00" 형식 검증 (구형 "월-3" 형식 걸러냄) */
function isValidTimeSlot(s) {
  return typeof s === "string" && /^[월화수목금]-\d{2}:\d{2}$/.test(s);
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

  const put = await fetch(uploadUrl, {
    method: "PUT",
    body: file,
    headers: { "Content-Type": file.type },
  });
  if (!put.ok) throw new Error(`사진 업로드 실패 (${put.status})`);
  return imageUrl;
}

function buildImageHtml(product, cls) {
  const fallback = `<div class="img-fallback ${cls}"><span>📦</span><span class="img-fallback-label">사진 준비 중</span></div>`;
  if (!product.imageUrl) return fallback;
  const fb = fallback.replace(/"/g, "&quot;");
  return `<img class="${cls}" src="${escapeHtml(product.imageUrl)}" alt="${escapeHtml(product.title)}" onerror="this.outerHTML='${fb}'" />`;
}

/* ===========================================================
 * 공강 유틸 — 시간대 형식 "화-13:00"
 * =========================================================== */
const DAYS     = ["월", "화", "수", "목", "금"];
const TIME_SLOTS = [
  "09:00","10:00","11:00","12:00","13:00",
  "14:00","15:00","16:00","17:00","18:00",
];

/**
 * freeTimes 배열(["화-13:00","화-14:00","목-09:00",...])을
 * 요일별 연속 구간으로 묶어 사람이 읽기 좋은 문자열로 반환.
 *
 * 예: ["화-13:00","화-14:00","목-09:00"]
 *   → "화 13:00~15:00, 목 09:00~10:00"
 *
 * "HH:MM" 형식이 아닌 구형 항목은 자동 무시.
 */
function formatFreeTimes(freeTimes) {
  if (!freeTimes || !freeTimes.length) return "";

  // 유효한 시간대만 필터
  const valid = freeTimes.filter(isValidTimeSlot);
  if (!valid.length) return "";

  // 요일별로 시간 모으기
  const map = new Map();
  valid.forEach((s) => {
    const [day, time] = s.split("-");
    if (!map.has(day)) map.set(day, new Set());
    map.get(day).add(time);
  });

  // 시간 → 정수 시(hour) 변환
  const toHour = (t) => parseInt(t.split(":")[0], 10);

  // 연속 구간 묶기
  const parts = [];
  DAYS.filter((d) => map.has(d)).forEach((day) => {
    const hours = [...map.get(day)]
      .map(toHour)
      .sort((a, b) => a - b);

    // 연속 구간 그룹화
    const groups = [];
    let start = hours[0], prev = hours[0];
    for (let i = 1; i < hours.length; i++) {
      if (hours[i] === prev + 1) {
        prev = hours[i];
      } else {
        groups.push([start, prev]);
        start = prev = hours[i];
      }
    }
    groups.push([start, prev]);

    groups.forEach(([s, e]) => {
      const startStr = `${String(s).padStart(2,"0")}:00`;
      const endStr   = `${String(e + 1).padStart(2,"0")}:00`;
      parts.push(`${day} ${startStr}~${endStr}`);
    });
  });

  return parts.join(", ");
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

function matchesSearch(p) {
  if (!searchKeyword) return true;
  const kw = searchKeyword.toLowerCase();
  return [p.title, p.course].filter(Boolean).join(" ").toLowerCase().includes(kw);
}

function filterProducts(all) {
  let list = all;
  if      (currentTab === "교재")     list = list.filter((p) => p.course);
  else if (currentTab === "자취용품") list = list.filter((p) => !p.course);
  else if (currentTab === "찜목록")   list = list.filter((p) => isFavorite(p.id));
  else if (currentTab === "과목별")   list = list.filter((p) => p.course);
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
  const courseLine = product.course
    ? `<div class="card-subject">${escapeHtml(product.course)}</div>` : "";
  const badgesHtml = buildBadgesHtml(product);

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
      <div class="card-price">${formatPrice(product.price)}</div>
    </div>`;

  card.querySelector(".fav-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    const now = toggleFavorite(product.id);
    const btn = e.currentTarget;
    btn.classList.toggle("is-fav", now);
    btn.textContent = now ? "♥" : "♡";
    btn.setAttribute("aria-pressed", String(now));
    if (currentTab === "찜목록" && !now) renderList();
  });

  const open = () => showDetail(product.id);
  card.addEventListener("click", open);
  card.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
  });

  return card;
}

async function renderList() {
  productGrid.innerHTML   = "";
  subjectGroups.innerHTML = "";
  emptyListMsg.hidden     = true;

  let all;
  try {
    all = await loadProducts();
    cachedProducts = all;
  } catch (err) {
    productGrid.hidden    = false;
    subjectGroups.hidden  = true;
    productGrid.innerHTML =
      `<p class="empty-msg" style="color:var(--color-danger)">목록을 불러오지 못했습니다.<br>${escapeHtml(err.message)}</p>`;
    updateCountBadge(0);
    return;
  }

  const list = filterProducts(all);
  updateCountBadge(list.length);

  if (currentTab === "과목별") {
    productGrid.hidden   = true;
    subjectGroups.hidden = false;
    renderSubjectGroups(list);
    return;
  }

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
 * 화면 3 — 상품 상세
 * =========================================================== */
const detailContent = document.getElementById("detailContent");

/** 공강 매칭 HTML 블록 — 구형 교시 형식은 무시 */
function buildFreeTimeMatchHtml(product) {
  // freeTimes 없거나 유효한 시간대 항목이 없는 경우
  const sellerTimes = (product.freeTimes ?? []).filter(isValidTimeSlot);

  if (!sellerTimes.length) {
    return `<div class="free-time-block">
      <h4 class="free-time-title">🕐 공강 매칭</h4>
      <p class="free-time-none">판매자가 공강 시간을 등록하지 않았어요.</p>
    </div>`;
  }

  const myTimes    = loadMyFreeTimes();
  const overlap    = sellerTimes.filter((t) => myTimes.includes(t));
  const sellerStr  = formatFreeTimes(sellerTimes);
  const overlapStr = formatFreeTimes(overlap);

  const matchHtml = overlap.length
    ? `<div class="free-time-match">🤝 같이 비는 시간: <strong>${escapeHtml(overlapStr)}</strong></div>`
    : `<div class="free-time-no-match">겹치는 공강이 없어요. 연락해서 시간을 정해 보세요.</div>`;

  return `<div class="free-time-block">
    <h4 class="free-time-title">🕐 공강 매칭</h4>
    <p class="free-time-seller">판매자 공강: <span>${escapeHtml(sellerStr)}</span></p>
    ${matchHtml}
  </div>`;
}

async function showDetail(id) {
  let product = cachedProducts.find((p) => p.id === id);
  if (!product) {
    try { cachedProducts = await loadProducts(); } catch { return; }
    product = cachedProducts.find((p) => p.id === id);
  }
  if (!product) return;

  const fav = isFavorite(product.id);

  // 판매자 행 — 항상 sellerName 필드 사용
  const sellerRow = product.sellerName
    ? `<div class="detail-row"><dt>판매자</dt><dd>${escapeHtml(product.sellerName)}</dd></div>` : "";

  // 과목명 행
  const courseRow = product.course
    ? `<div class="detail-row"><dt>과목명</dt><dd>${escapeHtml(product.course)}</dd></div>` : "";

  // 교수명 행 — 교재일 때(course가 있거나 professor 필드가 있을 때)만 표시
  const professorRow = product.professor
    ? `<div class="detail-row"><dt>교수명</dt><dd>${escapeHtml(product.professor)}</dd></div>` : "";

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
      ${sellerRow}
      ${courseRow}
      ${professorRow}
    </dl>
    <div class="detail-description">
      <h4 class="detail-desc-title">상품 설명</h4>
      <p class="detail-desc-body">${descHtml}</p>
    </div>
    ${buildFreeTimeMatchHtml(product)}`;

  document.getElementById("detailFavBtn").addEventListener("click", () => {
    const now = toggleFavorite(product.id);
    const btn = document.getElementById("detailFavBtn");
    btn.classList.toggle("is-fav", now);
    btn.textContent = now ? "♥" : "♡";
    btn.setAttribute("aria-pressed", String(now));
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
  if (!file) {
    selectedImageFile = null;
    imagePreview.hidden = true;
    imagePreviewImg.removeAttribute("src");
    return;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    showFormAlert("사진은 5MB 이하로 올려 주세요");
    selectedImageFile = null;
    imageInput.value  = "";
    imagePreview.hidden = true;
    imagePreviewImg.removeAttribute("src");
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
  const professor   = document.getElementById("professorInput").value.trim(); // 교수명
  const description = document.getElementById("descriptionInput").value.trim();
  const sellerName  = loadNickname();   // 판매자 = 항상 내 닉네임
  const freeTimes   = loadMyFreeTimes();

  if (!title && !price) { showFormAlert("제목과 가격을 입력해 주세요."); return; }
  if (!title)            { showFormAlert("제목을 입력해 주세요."); return; }
  if (!price)            { showFormAlert("가격을 입력해 주세요."); return; }

  if (selectedImageFile && selectedImageFile.size > MAX_IMAGE_BYTES) {
    showFormAlert("사진은 5MB 이하로 올려 주세요");
    return;
  }

  hideFormAlert();

  const submitBtn = productForm.querySelector('[type="submit"]');
  submitBtn.disabled    = true;
  submitBtn.textContent = "등록 중…";

  try {
    let imageUrl;
    if (selectedImageFile) imageUrl = await uploadImage(selectedImageFile);

    // professor와 sellerName이 완전히 분리된 필드로 전송
    await saveProduct({ title, course, professor, price: Number(price), imageUrl, description, sellerName, freeTimes });
  } catch (err) {
    showFormAlert(`등록에 실패했습니다: ${escapeHtml(err.message)}`);
    submitBtn.disabled    = false;
    submitBtn.textContent = "등록하기";
    return;
  }

  selectedImageFile     = null;
  submitBtn.disabled    = false;
  submitBtn.textContent = "등록하기";

  await renderList();
  showView("list");
});

/* ===========================================================
 * 화면 4 — 프로필
 * =========================================================== */
const nicknameInput    = document.getElementById("nicknameInput");
const saveNicknameBtn  = document.getElementById("saveNicknameBtn");
const nicknameSavedMsg = document.getElementById("nicknameSavedMsg");
const freeTimeTableBody = document.getElementById("freeTimeTable").querySelector("tbody");
const myProductGrid    = document.getElementById("myProductGrid");
const myProductEmpty   = document.getElementById("myProductEmpty");
const headerNickname   = document.getElementById("headerNickname");

/** 헤더 닉네임 레이블 갱신 */
function updateHeaderNickname() {
  const n = loadNickname();
  if (headerNickname) {
    headerNickname.textContent = n ? `${n}님` : "";
  }
}

/** 시간표 tbody 렌더링 — 시간대 형식 */
function renderTimetable() {
  const selected = loadMyFreeTimes();
  freeTimeTableBody.innerHTML = "";
  DAYS.forEach((day) => {
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    th.textContent = day;
    tr.appendChild(th);
    TIME_SLOTS.forEach((slot) => {
      const key = `${day}-${slot}`;
      const td  = document.createElement("td");
      td.setAttribute("data-key", key);
      td.setAttribute("role", "checkbox");
      td.setAttribute("aria-checked", String(selected.includes(key)));
      td.setAttribute("tabindex", "0");
      td.title = `${day} ${slot}`;
      if (selected.includes(key)) td.classList.add("selected");
      td.addEventListener("click", () => toggleCell(td, key));
      td.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggleCell(td, key); }
      });
      tr.appendChild(td);
    });
    freeTimeTableBody.appendChild(tr);
  });
}

function toggleCell(td, key) {
  const times = loadMyFreeTimes();
  const idx   = times.indexOf(key);
  if (idx === -1) {
    times.push(key);
    td.classList.add("selected");
    td.setAttribute("aria-checked", "true");
  } else {
    times.splice(idx, 1);
    td.classList.remove("selected");
    td.setAttribute("aria-checked", "false");
  }
  saveMyFreeTimes(times);
}

async function renderMyProducts() {
  myProductGrid.innerHTML = "";
  myProductEmpty.hidden   = true;

  const nickname = loadNickname();
  if (!nickname) { myProductEmpty.hidden = false; return; }

  let all;
  try {
    all = await loadProducts();
    cachedProducts = all;
  } catch { myProductEmpty.hidden = false; return; }

  const mine = all.filter((p) => p.sellerName === nickname);
  if (!mine.length) { myProductEmpty.hidden = false; return; }
  mine.forEach((p) => myProductGrid.appendChild(createCard(p)));
}

function openProfile() {
  const nickname = loadNickname();

  // 닉네임 없으면 타이틀 "프로필 설정", 있으면 "내 프로필"
  const profileTitle = document.querySelector("#profileView .view-title");
  if (profileTitle) {
    profileTitle.childNodes[0].textContent = nickname ? "내 프로필" : "프로필 설정";
  }

  nicknameInput.value     = nickname;
  nicknameSavedMsg.hidden = true;
  renderTimetable();
  renderMyProducts();
  showView("profile");
}

saveNicknameBtn.addEventListener("click", () => {
  const val = nicknameInput.value.trim();
  if (!val) { nicknameInput.focus(); return; }
  saveNickname(val);
  updateHeaderNickname();

  // 저장 후 타이틀도 갱신
  const profileTitle = document.querySelector("#profileView .view-title");
  if (profileTitle) profileTitle.childNodes[0].textContent = "내 프로필";

  nicknameSavedMsg.hidden = false;
  setTimeout(() => { nicknameSavedMsg.hidden = true; }, 2000);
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
  renderList();
});

document.getElementById("tabBar").addEventListener("click", (e) => {
  const tab = e.target.closest(".tab");
  if (!tab) return;
  currentTab = tab.dataset.tab;
  document.querySelectorAll("#tabBar .tab").forEach((t) => t.classList.remove("active"));
  tab.classList.add("active");
  renderList();
});

searchInput.addEventListener("input", () => {
  searchKeyword = searchInput.value.trim();
  renderList();
});

document.querySelectorAll('[data-action="back-to-list"]').forEach((btn) => {
  btn.addEventListener("click", () => showView("list"));
});

/* ===========================================================
 * 초기 실행
 * =========================================================== */

// 온보딩 배너
const ONBOARDING_KEY     = "campus-market-onboarding-dismissed";
const onboardingBanner   = document.getElementById("onboardingBanner");
const onboardingCloseBtn = document.getElementById("onboardingCloseBtn");

if (localStorage.getItem(ONBOARDING_KEY)) {
  onboardingBanner.hidden = true;
}
onboardingCloseBtn.addEventListener("click", () => {
  onboardingBanner.hidden = true;
  localStorage.setItem(ONBOARDING_KEY, "1");
});

// 헤더 닉네임 초기 표시
updateHeaderNickname();

renderList();
showView("list");

/* ===========================================================
 * 히어로 검색창 ↔ 헤더 #searchInput 동기화
 * =========================================================== */
const heroSearchInput = document.getElementById("heroSearchInput");
if (heroSearchInput) {
  heroSearchInput.addEventListener("input", () => {
    searchInput.value = heroSearchInput.value;
    searchKeyword     = heroSearchInput.value.trim();
    renderList();
  });
  searchInput.addEventListener("input", () => {
    heroSearchInput.value = searchInput.value;
  });
}
