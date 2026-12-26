(function () {
  "use strict";

  const STORAGE_KEYS = {
    read: "daily_three_read_v1",
    bookmarks: "daily_three_bookmarks_v1",
    theme: "daily_three_theme_v1",
    fontSize: "daily_three_fontsize_v1"
  };

  const FONT_SIZES = ["sm", "md", "lg"];

  const state = {
    data: null,
    activeDateIndex: 0,
    activeStoryIndex: null,
    readIds: new Set(loadJson(STORAGE_KEYS.read, [])),
    bookmarks: new Set(loadJson(STORAGE_KEYS.bookmarks, [])),
    theme: localStorage.getItem(STORAGE_KEYS.theme) || "light",
    fontSize: localStorage.getItem(STORAGE_KEYS.fontSize) || "md"
  };

  // DOM 參照
  const el = {
    body: document.body,
    editionTabs: document.getElementById("edition-tabs"),
    storiesContainer: document.getElementById("stories-container"),
    mastheadIssue: document.getElementById("masthead-issue"),
    mastheadWeekday: document.getElementById("masthead-weekday"),
    mastheadDate: document.getElementById("masthead-date"),
    editionSummary: document.getElementById("edition-summary"),
    editionTotalTime: document.getElementById("edition-total-time"),
    readingProgressText: document.getElementById("reading-progress-text"),
    readingMeterFill: document.getElementById("reading-meter-fill"),
    bookmarkCount: document.getElementById("bookmark-count"),
    btnPrevDay: document.getElementById("btn-prev-day"),
    btnNextDay: document.getElementById("btn-next-day"),
    btnBookmarks: document.getElementById("btn-bookmarks"),
    btnAutomation: document.getElementById("btn-automation"),
    footerBtnAutomation: document.getElementById("footer-btn-automation"),
    footerBtnReset: document.getElementById("footer-btn-reset"),
    btnFontDec: document.getElementById("btn-font-dec"),
    btnFontInc: document.getElementById("btn-font-inc"),
    btnThemeToggle: document.getElementById("btn-theme-toggle"),
    // Reader Modal
    readerOverlay: document.getElementById("reader-overlay"),
    readerNum: document.getElementById("reader-num"),
    readerCategory: document.getElementById("reader-category"),
    readerTitle: document.getElementById("reader-title"),
    readerSubtitle: document.getElementById("reader-subtitle"),
    readerDate: document.getElementById("reader-date"),
    readerReadtime: document.getElementById("reader-readtime"),
    readerRegion: document.getElementById("reader-region"),
    readerFigure: document.getElementById("reader-figure"),
    readerImage: document.getElementById("reader-image"),
    readerCaption: document.getElementById("reader-caption"),
    readerTakeaways: document.getElementById("reader-takeaways"),
    readerProse: document.getElementById("reader-prose"),
    readerImpact: document.getElementById("reader-impact"),
    readerSources: document.getElementById("reader-sources"),
    readerBtnBookmark: document.getElementById("reader-btn-bookmark"),
    readerBtnClose: document.getElementById("reader-btn-close"),
    readerBtnMarkRead: document.getElementById("reader-btn-mark-read"),
    readerBtnCopy: document.getElementById("reader-btn-copy"),
    readerBtnPrev: document.getElementById("reader-btn-prev"),
    readerBtnNext: document.getElementById("reader-btn-next"),
    // Bookmarks Drawer
    bookmarksOverlay: document.getElementById("bookmarks-overlay"),
    bookmarksList: document.getElementById("bookmarks-list"),
    bookmarksBtnClose: document.getElementById("bookmarks-btn-close"),
    // Automation Drawer
    automationOverlay: document.getElementById("automation-overlay"),
    automationBtnClose: document.getElementById("automation-btn-close"),
    // Toast
    toast: document.getElementById("toast")
  };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {
      // ignore storage quota errors
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, 2400);
  }

  function applyTheme(theme) {
    state.theme = theme;
    if (theme === "dark") {
      document.documentElement.setAttribute("data-theme", "dark");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
    try { localStorage.setItem(STORAGE_KEYS.theme, theme); } catch (_) {}
  }

  function applyFontSize(size) {
    if (!FONT_SIZES.includes(size)) size = "md";
    state.fontSize = size;
    el.body.setAttribute("data-font-size", size);
    try { localStorage.setItem(STORAGE_KEYS.fontSize, size); } catch (_) {}
  }

  function getActiveEdition() {
    return state.data.editions[state.activeDateIndex];
  }

  function getStoryById(id) {
    for (let eIdx = 0; eIdx < state.data.editions.length; eIdx++) {
      const edition = state.data.editions[eIdx];
      for (let sIdx = 0; sIdx < edition.stories.length; sIdx++) {
        if (edition.stories[sIdx].id === id) {
          return { edition, story: edition.stories[sIdx], eIdx, sIdx };
        }
      }
    }
    return null;
  }

  function calcTotalReadMinutes(stories) {
    let total = 0;
    stories.forEach((s) => {
      const m = parseFloat(String(s.readTime || "1").match(/[\d.]+/)?.[0] || "1");
      total += m;
    });
    return Math.round(total);
  }

  function updateProgress() {
    const edition = getActiveEdition();
    const readCount = edition.stories.filter((s) => state.readIds.has(s.id)).length;
    const total = edition.stories.length;
    el.readingProgressText.textContent = `${edition.isToday ? "今日" : edition.shortDate}已讀 ${readCount} / ${total} 則`;
    const pct = total > 0 ? Math.round((readCount / total) * 100) : 0;
    el.readingMeterFill.style.width = `${pct}%`;

    const bmCount = state.bookmarks.size;
    el.bookmarkCount.textContent = String(bmCount);
    el.bookmarkCount.hidden = bmCount === 0;
  }

  function renderEditionTabs() {
    el.editionTabs.innerHTML = state.data.editions
      .map((ed, idx) => {
        const isActive = idx === state.activeDateIndex;
        return `
          <button
            type="button"
            role="tab"
            id="tab-edition-${ed.date}"
            aria-selected="${isActive}"
            class="edition-tab ${isActive ? "active" : ""}"
            data-index="${idx}">
            <span>${escapeHtml(ed.shortDate)} ${escapeHtml(ed.weekdayZh)}</span>
            ${ed.isToday ? '<span class="tab-tag">今日</span>' : ""}
          </button>
        `;
      })
      .join("");

    el.editionTabs.querySelectorAll(".edition-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeDateIndex = Number(btn.dataset.index);
        renderAll();
      });
    });

    // 日期切換按鈕狀態（index 0 為最新日期，index 大為較早日期）
    el.btnPrevDay.disabled = state.activeDateIndex >= state.data.editions.length - 1;
    el.btnNextDay.disabled = state.activeDateIndex <= 0;
  }

  function renderMediaBlock(story, edition) {
    if (story.image) {
      return `
        <img src="${escapeHtml(story.image)}" alt="${escapeHtml(story.title)} 示意插畫" loading="eager">
        <span class="story-media-tag">${escapeHtml(story.region)}</span>
      `;
    }
    return `
      <div class="typographic-plate" aria-hidden="true">
        <div class="plate-top">
          <span>${escapeHtml(story.category)}</span>
          <span>${escapeHtml(story.region)}</span>
        </div>
        <div class="plate-keyword">${escapeHtml(story.plateKeyword || story.category)}</div>
        <div class="plate-bottom">
          <span class="plate-date">${escapeHtml(edition.displayDate)}</span>
          <span class="plate-num">${escapeHtml(story.rank)}</span>
        </div>
      </div>
    `;
  }

  function renderStories() {
    const edition = getActiveEdition();
    el.mastheadIssue.textContent = edition.issue;
    el.mastheadWeekday.textContent = edition.weekday;
    el.mastheadDate.textContent = edition.displayDate;
    el.editionSummary.textContent = edition.summary;
    el.editionTotalTime.textContent = `全文總計約 ${calcTotalReadMinutes(edition.stories)} 分鐘閱讀`;

    el.storiesContainer.innerHTML = edition.stories
      .map((story, idx) => {
        const isLead = idx === 0;
        const isRead = state.readIds.has(story.id);
        const isSaved = state.bookmarks.has(story.id);
        const sourceNames = story.sources.map((s) => s.name).slice(0, 2).join("、");

        return `
          <article class="story-card ${isLead ? "lead" : "secondary"} ${isRead ? "is-read" : ""}" id="story-card-${story.rank}">
            <div class="story-media" data-open-story="${idx}" role="button" tabindex="0" aria-label="閱讀報導：${escapeHtml(story.title)}">
              ${renderMediaBlock(story, edition)}
            </div>
            <div class="story-content">
              <div>
                <div class="story-kicker-row">
                  <div class="story-kicker-left">
                    <span class="story-num">${escapeHtml(story.rank)}</span>
                    <span class="story-category">${escapeHtml(story.category)}</span>
                  </div>
                  ${isRead ? '<span class="read-status-chip">✓ 已讀</span>' : ""}
                </div>
                <h2 class="story-title" data-open-story="${idx}">${escapeHtml(story.title)}</h2>
                <p class="story-excerpt">${escapeHtml(story.excerpt)}</p>
                ${
                  isLead
                    ? `<ul class="story-lead-points">
                        ${story.takeaways.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}
                      </ul>`
                    : ""
                }
              </div>
              <div class="story-footer">
                <span class="story-source-info" title="來源：${escapeHtml(sourceNames)}">
                  <span>${escapeHtml(story.readTime)}</span>
                  <span aria-hidden="true">·</span>
                  <span>${escapeHtml(sourceNames)}</span>
                </span>
                <div class="story-actions">
                  <button
                    type="button"
                    class="action-icon-btn ${isSaved ? "active" : ""}"
                    data-toggle-bookmark="${escapeHtml(story.id)}"
                    aria-label="${isSaved ? "取消收藏" : "收藏報導"}"
                    title="${isSaved ? "取消收藏" : "收藏報導"}">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>
                  </button>
                  <button type="button" class="read-more-btn" data-open-story="${idx}">
                    閱讀全文 <span aria-hidden="true">→</span>
                  </button>
                </div>
              </div>
            </div>
          </article>
        `;
      })
      .join("");

    // 綁定卡片點擊事件
    el.storiesContainer.querySelectorAll("[data-open-story]").forEach((node) => {
      node.addEventListener("click", () => {
        openReader(Number(node.dataset.openStory));
      });
      if (node.getAttribute("role") === "button") {
        node.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openReader(Number(node.dataset.openStory));
          }
        });
      }
    });

    el.storiesContainer.querySelectorAll("[data-toggle-bookmark]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleBookmark(btn.dataset.toggleBookmark);
      });
    });
  }

  function toggleBookmark(storyId) {
    if (state.bookmarks.has(storyId)) {
      state.bookmarks.delete(storyId);
      showToast("已從收藏清單移除");
    } else {
      state.bookmarks.add(storyId);
      showToast("已加入收藏清單");
    }
    saveJson(STORAGE_KEYS.bookmarks, Array.from(state.bookmarks));
    renderStories();
    updateProgress();
    if (!el.readerOverlay.hidden && state.activeStoryIndex !== null) {
      const current = getActiveEdition().stories[state.activeStoryIndex];
      if (current && current.id === storyId) {
        el.readerBtnBookmark.classList.toggle("active", state.bookmarks.has(storyId));
      }
    }
    if (!el.bookmarksOverlay.hidden) {
      renderBookmarksList();
    }
  }

  function toggleRead(storyId, silent = false) {
    if (state.readIds.has(storyId)) {
      state.readIds.delete(storyId);
      if (!silent) showToast("已取消已讀標記");
    } else {
      state.readIds.add(storyId);
      if (!silent) showToast("已標記為已讀");
    }
    saveJson(STORAGE_KEYS.read, Array.from(state.readIds));
    renderStories();
    updateProgress();
    updateReaderReadButton();
  }

  function updateReaderReadButton() {
    if (state.activeStoryIndex === null) return;
    const story = getActiveEdition().stories[state.activeStoryIndex];
    const isRead = state.readIds.has(story.id);
    el.readerBtnMarkRead.textContent = isRead ? "✓ 已閱讀" : "標記已讀";
    el.readerBtnMarkRead.classList.toggle("is-read", isRead);
  }

  function openReader(storyIdx) {
    const edition = getActiveEdition();
    const story = edition.stories[storyIdx];
    if (!story) return;

    state.activeStoryIndex = storyIdx;
    closeOverlays(true);

    el.readerNum.textContent = story.rank;
    el.readerCategory.textContent = story.category;
    el.readerTitle.textContent = story.title;
    el.readerSubtitle.textContent = story.subtitle;
    el.readerDate.textContent = `${edition.displayDate}（${edition.weekdayZh}）`;
    el.readerReadtime.textContent = `約 ${story.readTime}閱讀`;
    el.readerRegion.textContent = story.region;

    if (story.image) {
      el.readerFigure.hidden = false;
      el.readerImage.src = story.image;
      el.readerImage.alt = `${story.title} 示意插畫`;
      el.readerCaption.textContent = story.imageCaption || "";
    } else {
      el.readerFigure.hidden = true;
    }

    el.readerTakeaways.innerHTML = story.takeaways
      .map((t) => `<li>${escapeHtml(t)}</li>`)
      .join("");

    el.readerProse.innerHTML = story.body
      .map((p) => `<p>${escapeHtml(p)}</p>`)
      .join("");

    el.readerImpact.textContent = story.impact;

    el.readerSources.innerHTML = story.sources
      .map(
        (src) => `
        <li>
          <a href="${escapeHtml(src.url)}" target="_blank" rel="noopener noreferrer">
            <span>${escapeHtml(src.name)}</span>
            <span aria-hidden="true">↗</span>
          </a>
        </li>
      `
      )
      .join("");

    el.readerBtnBookmark.classList.toggle("active", state.bookmarks.has(story.id));
    el.readerBtnPrev.disabled = storyIdx <= 0;
    el.readerBtnNext.disabled = storyIdx >= edition.stories.length - 1;
    updateReaderReadButton();

    el.readerOverlay.hidden = false;
    el.body.classList.add("modal-open");
    document.querySelector(".reader-body").scrollTop = 0;

    // 打開閱讀視窗後自動標記已讀（可隨時取消）
    if (!state.readIds.has(story.id)) {
      state.readIds.add(story.id);
      saveJson(STORAGE_KEYS.read, Array.from(state.readIds));
      renderStories();
      updateProgress();
      updateReaderReadButton();
    }
  }

  function renderBookmarksList() {
    const items = Array.from(state.bookmarks)
      .map((id) => getStoryById(id))
      .filter(Boolean);

    if (items.length === 0) {
      el.bookmarksList.innerHTML = `
        <div class="empty-state">
          <p>尚未收藏任何報導。</p>
          <p>點擊任一則新聞旁的書籤圖示，即可保存日後重讀。</p>
        </div>
      `;
      return;
    }

    el.bookmarksList.innerHTML = items
      .map(
        ({ edition, story, eIdx, sIdx }) => `
        <div class="bookmark-item">
          <div class="bookmark-item-meta">
            <span>${escapeHtml(edition.displayDate)} · ${escapeHtml(story.category)}</span>
            <button type="button" class="bookmark-remove-btn" data-remove-bm="${escapeHtml(story.id)}">移除</button>
          </div>
          <button type="button" class="bookmark-item-title" data-jump-e="${eIdx}" data-jump-s="${sIdx}">
            ${escapeHtml(story.title)}
          </button>
        </div>
      `
      )
      .join("");

    el.bookmarksList.querySelectorAll("[data-remove-bm]").forEach((btn) => {
      btn.addEventListener("click", () => toggleBookmark(btn.dataset.removeBm));
    });

    el.bookmarksList.querySelectorAll("[data-jump-e]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeDateIndex = Number(btn.dataset.jumpE);
        renderAll();
        openReader(Number(btn.dataset.jumpS));
      });
    });
  }

  function openBookmarks() {
    closeOverlays(true);
    renderBookmarksList();
    el.bookmarksOverlay.hidden = false;
    el.body.classList.add("modal-open");
  }

  function openAutomation() {
    closeOverlays(true);
    el.automationOverlay.hidden = false;
    el.body.classList.add("modal-open");
  }

  function closeOverlays(keepScrollLock = false) {
    el.readerOverlay.hidden = true;
    el.bookmarksOverlay.hidden = true;
    el.automationOverlay.hidden = true;
    if (!keepScrollLock) {
      el.body.classList.remove("modal-open");
      state.activeStoryIndex = null;
    }
  }

  async function copySummary() {
    if (state.activeStoryIndex === null) return;
    const edition = getActiveEdition();
    const story = edition.stories[state.activeStoryIndex];
    const text = [
      `【三則 Daily Three · ${edition.displayDate}】`,
      `${story.rank}. ${story.title}`,
      "",
      ...story.takeaways.map((t) => `• ${t}`),
      "",
      `來源：${story.sources.map((s) => `${s.name} ${s.url}`).join(" | ")}`
    ].join("\n");

    try {
      await navigator.clipboard.writeText(text);
      showToast("已複製新聞摘要，可直接貼上分享");
    } catch (_) {
      showToast("無法自動複製，請手動選取內容");
    }
  }

  function bindEvents() {
    el.btnPrevDay.addEventListener("click", () => {
      if (state.activeDateIndex < state.data.editions.length - 1) {
        state.activeDateIndex += 1;
        renderAll();
      }
    });

    el.btnNextDay.addEventListener("click", () => {
      if (state.activeDateIndex > 0) {
        state.activeDateIndex -= 1;
        renderAll();
      }
    });

    el.btnBookmarks.addEventListener("click", openBookmarks);
    el.btnAutomation.addEventListener("click", openAutomation);
    el.footerBtnAutomation.addEventListener("click", openAutomation);

    el.footerBtnReset.addEventListener("click", () => {
      state.readIds.clear();
      saveJson(STORAGE_KEYS.read, []);
      renderStories();
      updateProgress();
      showToast("已重設所有閱讀進度");
    });

    el.btnThemeToggle.addEventListener("click", () => {
      applyTheme(state.theme === "dark" ? "light" : "dark");
    });

    el.btnFontDec.addEventListener("click", () => {
      const idx = FONT_SIZES.indexOf(state.fontSize);
      if (idx > 0) applyFontSize(FONT_SIZES[idx - 1]);
    });

    el.btnFontInc.addEventListener("click", () => {
      const idx = FONT_SIZES.indexOf(state.fontSize);
      if (idx < FONT_SIZES.length - 1) applyFontSize(FONT_SIZES[idx + 1]);
    });

    // Reader controls
    el.readerBtnClose.addEventListener("click", () => closeOverlays());
    el.bookmarksBtnClose.addEventListener("click", () => closeOverlays());
    el.automationBtnClose.addEventListener("click", () => closeOverlays());

    [el.readerOverlay, el.bookmarksOverlay, el.automationOverlay].forEach((overlay) => {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) closeOverlays();
      });
    });

    el.readerBtnBookmark.addEventListener("click", () => {
      if (state.activeStoryIndex === null) return;
      toggleBookmark(getActiveEdition().stories[state.activeStoryIndex].id);
    });

    el.readerBtnMarkRead.addEventListener("click", () => {
      if (state.activeStoryIndex === null) return;
      toggleRead(getActiveEdition().stories[state.activeStoryIndex].id);
    });

    el.readerBtnCopy.addEventListener("click", copySummary);

    el.readerBtnPrev.addEventListener("click", () => {
      if (state.activeStoryIndex > 0) openReader(state.activeStoryIndex - 1);
    });

    el.readerBtnNext.addEventListener("click", () => {
      const len = getActiveEdition().stories.length;
      if (state.activeStoryIndex < len - 1) openReader(state.activeStoryIndex + 1);
    });

    // 鍵盤快捷鍵
    document.addEventListener("keydown", (e) => {
      if (e.target.matches("input, textarea")) return;
      if (e.key === "Escape") {
        closeOverlays();
        return;
      }
      if (!el.readerOverlay.hidden) {
        if (e.key === "ArrowLeft" && state.activeStoryIndex > 0) {
          openReader(state.activeStoryIndex - 1);
        } else if (
          e.key === "ArrowRight" &&
          state.activeStoryIndex < getActiveEdition().stories.length - 1
        ) {
          openReader(state.activeStoryIndex + 1);
        }
        return;
      }
      if (el.bookmarksOverlay.hidden && el.automationOverlay.hidden) {
        if (["1", "2", "3"].includes(e.key)) {
          openReader(Number(e.key) - 1);
        } else if (e.key === "ArrowLeft" && state.activeDateIndex < state.data.editions.length - 1) {
          state.activeDateIndex += 1;
          renderAll();
        } else if (e.key === "ArrowRight" && state.activeDateIndex > 0) {
          state.activeDateIndex -= 1;
          renderAll();
        }
      }
    });
  }

  function renderAll() {
    renderEditionTabs();
    renderStories();
    updateProgress();
  }

  async function loadNewsData() {
    try {
      const res = await fetch("data/news.json", { cache: "no-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (_) {
      if (window.DAILY_THREE_DATA) {
        return window.DAILY_THREE_DATA;
      }
      throw new Error("無法載入新聞資料");
    }
  }

  async function init() {
    applyTheme(state.theme);
    applyFontSize(state.fontSize);
    bindEvents();

    try {
      state.data = await loadNewsData();
      renderAll();
    } catch (err) {
      el.storiesContainer.innerHTML = `<div class="empty-state">暫時無法載入今日新聞：${escapeHtml(err.message)}</div>`;
    }
  }

  init();
})();
