(() => {
  const BANNER_ID = "wdsk-overlay-login-banner";

  function buildLoginBannerEl(onDismiss) {
    const bar = document.createElement("div");
    bar.id = BANNER_ID;
    bar.style.cssText =
      "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;" +
      "display:flex;align-items:center;gap:12px;padding:10px 16px;border-radius:14px;" +
      "background:rgba(13,17,28,0.94);color:#f4f4f5;font:500 13px/1.35 system-ui,-apple-system,sans-serif;" +
      "border:1px solid rgba(56,189,248,0.45);box-shadow:0 8px 32px rgba(0,0,0,0.45);backdrop-filter:blur(12px);";

    const dot = document.createElement("span");
    dot.style.cssText =
      "width:8px;height:8px;border-radius:999px;background:#fbbf24;box-shadow:0 0 8px #fbbf24;flex-shrink:0;";

    const msg = document.createElement("span");
    const bold = document.createElement("strong");
    bold.textContent = "wdskOverlay: ";
    msg.appendChild(bold);
    msg.appendChild(
      document.createTextNode(
        "Войдите в аккаунт Google — после входа окно закроется само."
      )
    );

    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "✕";
    btn.style.cssText =
      "margin-left:4px;background:rgba(255,255,255,0.1);color:#e4e4e7;border:0;" +
      "border-radius:8px;padding:3px 8px;cursor:pointer;font-size:12px;";
    btn.addEventListener("click", () => {
      bar.remove();
      if (typeof onDismiss === "function") onDismiss();
    });

    bar.appendChild(dot);
    bar.appendChild(msg);
    bar.appendChild(btn);
    return bar;
  }

  // Keep a clean Trusted-Types-safe login banner visible on accounts.google.com OAuth pages too
  if (window.top === window && window.location.hostname === "accounts.google.com") {
    const mountOAuthBanner = () => {
      if (!document.body || document.getElementById(BANNER_ID)) return;
      document.body.appendChild(buildLoginBannerEl(null));
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", mountOAuthBanner, { once: true });
    } else {
      mountOAuthBanner();
    }
    return;
  }

  // Critical for Windows WebView2: initialization_script runs in subframes and OAuth redirects too.
  if (window.top !== window || window.location.origin !== "https://gemini.google.com") {
    return;
  }
  if (window.__wdskBridgeInitialized) {
    return;
  }
  window.__wdskBridgeInitialized = true;

  const pageMountedAt = performance.now();
  const HYDRATION_GRACE_MS = 3000;

  const SELECTORS = {
    editor: [
      "rich-textarea .ql-editor[contenteditable='true']",
      "div.ql-editor[contenteditable='true']",
      "[contenteditable='true'][role='textbox']",
      "[contenteditable='plaintext-only'][role='textbox']",
      "main [contenteditable='true']",
      "textarea[aria-label]",
      "main textarea",
    ],
    sendButton: [
      "button.send-button:not([disabled]):not([aria-disabled='true'])",
      "button[data-test-id='send-button']:not([disabled]):not([aria-disabled='true'])",
      "button[aria-label*='Send']:not([disabled]):not([aria-disabled='true'])",
      "button[aria-label*='Отправить']:not([disabled]):not([aria-disabled='true'])",
      ".send-button-container button:not([disabled]):not([aria-disabled='true'])",
      ".input-buttons-wrapper-bottom button[mat-icon-button]:not([disabled]):not([aria-disabled='true'])",
    ],
    stopButton: [
      "button.stop-button",
      "button[aria-label*='Stop']",
      "button[aria-label*='Остановить']",
      "button[aria-label*='stop' i]",
      "mat-icon[fonticon='stop']",
    ],
    fileInput: ["input[type='file']"],
    uploadMenuTrigger: [
      "button[aria-label*='Upload']",
      "button[aria-label*='Add files']",
      "button[aria-label*='Загрузить']",
      "button[aria-label*='загрузки']",
      "button[aria-label*='меню ввода']",
      "button[aria-label*='input menu' i]",
      "button[aria-label*='Добавить']",
      "[data-test-id='prompt-input'] button[aria-haspopup='menu']:not([data-test-id='bard-mode-menu-button'])",
      "uploader button",
    ],
    dropZone: [
      ".xap-uploader-dropzone",
      "[data-test-id='prompt-input']",
      "input-area-v2",
      ".input-area",
      ".input-area-container",
      "rich-textarea",
    ],
    attachmentPreview: [
      "uploader-file-preview",
      ".file-preview-container",
      "[data-test-id='prompt-input'] img[src^='blob:']",
      "[data-test-id='prompt-input'] img[src^='data:']",
      "[data-test-id='prompt-input'] [data-test-id*='attachment']",
      "[data-test-id='prompt-input'] [data-test-id*='file-preview']",
      "[data-test-id='prompt-input'] button[aria-label*='Удалить']",
      "[data-test-id='prompt-input'] button[aria-label*='Remove']",
    ],
    attachmentSpinner: [
      "uploader-file-preview .gem-attachment-content.loading",
      "uploader-file-preview .loading",
      "uploader-file-preview mat-progress-spinner",
      "uploader-file-preview [role='progressbar']",
      "uploader-file-preview [aria-busy='true']",
      ".file-preview-container .loading",
      ".file-preview-container mat-progress-spinner",
      ".file-preview-container [role='progressbar']",
      "[data-test-id='prompt-input'] [role='progressbar']",
      "[data-test-id='prompt-input'] [aria-busy='true']",
    ],
    modelSwitcherTrigger: [
      "button[data-test-id='bard-mode-menu-button']",
      "bard-mode-switcher button",
      "[data-test-id*='bard-mode'] button",
      "button[data-test-id*='mode-switcher']",
      "button[data-test-id*='model-picker']",
      "input-area-v2 button[aria-haspopup='menu']",
      ".input-buttons-wrapper-bottom button[aria-haspopup='menu']",
    ],
    cdkMenuPanel: [
      "gem-menu[data-test-id='gem-mode-menu']",
      "[data-test-id='bard-mode-desktop-gem-menu']",
      "bard-mode-switcher gem-menu[role='menu']",
      ".cdk-overlay-popover gem-menu[role='menu']",
      ".cdk-overlay-popover [role='menu']",
      ".cdk-overlay-container [role='menu']",
      ".cdk-overlay-container .mat-mdc-menu-panel",
      ".cdk-overlay-container mat-menu-panel",
      ".cdk-overlay-container .bard-mode-list-container",
      ".cdk-overlay-container [role='listbox']",
      "[role='menu']:has([data-test-id^='bard-mode-option-'])",
      "[role='menu']",
    ],
    modelResponseContainer: ["model-response", "[data-test-id='model-response']"],
    responseActions: [
      "message-actions",
      "button[aria-label*='Copy']",
      "button[aria-label*='Копировать']",
    ],
    newChatButton: [
      "a[href='/app']",
      "button[aria-label*='New chat']",
      "button[aria-label*='Новый чат']",
      "[data-test-id='new-chat-button']",
    ],
    sidebarToggle: [
      "button[aria-label*='Main menu']",
      "button[aria-label*='Главное меню']",
      "button[data-test-id='side-nav-menu-button']",
      "button[data-test-id='side-nav-sparkle-button']",
      "button[aria-label*='боковую панель']",
    ],
    sidebarChats: [
      "[data-test-id='side-nav'] a[href*='/app/']",
      "conversations-list a[href*='/app/']",
      "side-navigation-content a[href*='/app/']",
      "nav a[href*='/app/']",
      "a[data-test-id='conversation']",
      "[data-test-id='conversation']",
      "conversations-list [role='button']",
      ".conversation-items-container a",
      ".conversation-title",
    ],
    activeChatTitle: [
      "conversations-list a.selected",
      "[data-test-id='conversation'].selected",
      "a[aria-current='page']",
      "[aria-current='page']",
      "[data-test-id='conversation-title']",
    ],
    loginMarkers: [
      "a[href*='accounts.google.com/ServiceLogin']",
      "a[href*='accounts.google.com/v3/signin']",
      "a[href*='accounts.google.com/InteractiveLogin']",
      "a[href*='accounts.google.com/AccountChooser']",
      "button[aria-label='Sign in']",
      "button[aria-label='Войти']",
      "[role='dialog'] a[href*='ServiceLogin']",
    ],
    loggedInMarkers: [
      "a[href*='SignOutOptions']",
      "a[href*='myaccount.google.com']",
      "a[aria-label*='Google Account']",
      "button[aria-label*='Google Account']",
      "a[aria-label*='Аккаунт Google']",
      "button[aria-label*='Аккаунт Google']",
      "[data-test-id='side-nav'] a[href*='/app/']",
      "conversations-list a[href*='/app/']",
      "a[href*='/app/']",
    ],
  };

  const USER_QUERY_SELECTOR = "user-query, [data-test-id='user-query']";
  const MODEL_RESPONSE_SELECTOR = "model-response, [data-test-id='model-response']";
  const MESSAGE_NODE_SELECTOR = `${USER_QUERY_SELECTOR}, ${MODEL_RESPONSE_SELECTOR}`;

  function isUserQueryNode(node) {
    return Boolean(
      node && (node.tagName === "USER-QUERY" || node.getAttribute?.("data-test-id") === "user-query")
    );
  }

  function isModelResponseNode(node) {
    return Boolean(
      node &&
        (node.tagName === "MODEL-RESPONSE" || node.getAttribute?.("data-test-id") === "model-response")
    );
  }

  const THOUGHT_CONTAINER_SELECTOR =
    "model-thoughts, .model-thoughts, .thought-panel, .thoughts-container, .thinking-container, [data-test-id='thoughts'], [data-test-id='model-thoughts'], mat-expansion-panel, expansion-panel";

  let activeStream = null; // { requestId, stopFn }
  let uiMenuBusy = false;
  let lastKnownModelsState = {
    active_model_id: null,
    active_model_name: null,
    active_reasoning_level: null,
    trigger_label: null,
    is_auto: true,
    models: [],
  };
  const stagedUploads = new Map(); // upload_id -> Array<{ name, mime_type, size, chunks: string[] }>

  window.__wdskStageFileInit = (meta) => {
    if (!meta || !meta.upload_id) return;
    let list = stagedUploads.get(meta.upload_id);
    if (!list) {
      list = [];
      stagedUploads.set(meta.upload_id, list);
    }
    list[meta.file_index] = {
      name: meta.name || "file",
      mime_type: meta.mime_type || "application/octet-stream",
      size: meta.size || 0,
      chunks: [],
    };
  };

  window.__wdskStageChunk = (payload) => {
    if (!payload || !payload.upload_id) return;
    const list = stagedUploads.get(payload.upload_id);
    if (!list || !list[payload.file_index]) return;
    list[payload.file_index].chunks.push(payload.chunk || "");
  };

  function consumeStagedUpload(uploadId) {
    const list = stagedUploads.get(uploadId);
    stagedUploads.delete(uploadId);
    if (!list) return [];
    return list.filter(Boolean).map((item) => ({
      name: item.name,
      mime_type: item.mime_type,
      size: item.size,
      data_base64: item.chunks.join(""),
    }));
  }

  function emitToRust(payload) {
    try {
      const internals = window.__TAURI_INTERNALS__;
      if (internals && typeof internals.invoke === "function") {
        return internals
          .invoke("bridge_event", { payload })
          .then(() => true)
          .catch((err) => {
            console.error("[wdskOverlay] invoke(bridge_event) failed:", err);
            return false;
          });
      }
      return Promise.resolve(false);
    } catch (err) {
      console.error("[wdskOverlay] emitToRust error:", err);
      return Promise.resolve(false);
    }
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function withTimeout(promise, ms, label) {
    let timer = null;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  function queryFirst(selectors, root = document) {
    for (const sel of selectors || []) {
      try {
        const el = root.querySelector(sel);
        if (el) return el;
      } catch {
        // ignore invalid selector
      }
    }
    return null;
  }

  function queryAllMerged(selectors) {
    const seen = new Set();
    const out = [];
    for (const sel of selectors || []) {
      try {
        for (const el of document.querySelectorAll(sel)) {
          if (!seen.has(el)) {
            seen.add(el);
            out.push(el);
          }
        }
      } catch {
        // ignore invalid selector
      }
    }
    return out;
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    try {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
        return false;
      }
      if (el.getAttribute("data-visible") === "false" || el.hasAttribute("hidden")) {
        return false;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return true;
      // Angular custom host elements (e.g. <gem-menu-item>) can have display: contents / inline (0x0 rect) while children are visible
      if (style.display === "contents" || el.tagName.includes("-")) {
        for (const child of el.children) {
          const cr = child.getBoundingClientRect();
          if (cr.width > 0 && cr.height > 0) return true;
        }
      }
      return false;
    } catch {
      return true;
    }
  }

  function queryFirstVisible(selectors, root = document) {
    for (const sel of selectors || []) {
      try {
        for (const el of root.querySelectorAll(sel)) {
          if (isVisible(el)) return el;
        }
      } catch {
        // ignore invalid selector
      }
    }
    return null;
  }

  async function waitForVisibleSelector(selectors, timeoutMs = 4000) {
    const existing = queryFirstVisible(selectors);
    if (existing) return existing;
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          obs.disconnect();
          resolve(queryFirstVisible(selectors));
        }
      }, timeoutMs);
      const obs = new MutationObserver(() => {
        const found = queryFirstVisible(selectors);
        if (found && !settled) {
          settled = true;
          clearTimeout(timer);
          obs.disconnect();
          resolve(found);
        }
      });
      obs.observe(document.body || document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "style", "data-visible", "hidden"],
      });
    });
  }

  function isButtonEnabled(btn) {
    if (!btn) return false;
    if (btn.disabled) return false;
    if (btn.getAttribute("aria-disabled") === "true") return false;
    if (btn.classList && btn.classList.contains("disabled")) return false;
    return true;
  }

  // --- DOM -> Markdown converter (strictly excludes model-thoughts & UI chrome) ---
  const SKIP_TAGS = new Set([
    "BUTTON",
    "SVG",
    "SCRIPT",
    "STYLE",
    "MAT-ICON",
    "NOSCRIPT",
    "MODEL-THOUGHTS",
    "MAT-EXPANSION-PANEL",
    "EXPANSION-PANEL",
    "MESSAGE-ACTIONS",
  ]);

  function isHiddenOrThought(el) {
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.getAttribute("aria-hidden") === "true") return true;
    if (
      el.classList &&
      (el.classList.contains("code-block-decoration") ||
        el.classList.contains("visually-hidden") ||
        el.classList.contains("cdk-visually-hidden") ||
        el.classList.contains("model-thoughts") ||
        el.classList.contains("thought-panel") ||
        el.classList.contains("thoughts-container") ||
        el.classList.contains("thinking-container") ||
        el.classList.contains("thoughts-header"))
    ) {
      return true;
    }
    const testId = el.getAttribute("data-test-id");
    if (testId === "thoughts" || testId === "model-thoughts") return true;
    return false;
  }

  function convertTable(table) {
    const rows = Array.from(table.querySelectorAll("tr"));
    if (rows.length === 0) return "";
    const matrix = rows.map((tr) =>
      Array.from(tr.querySelectorAll("th, td")).map((cell) =>
        convertChildren(cell).replace(/\s+/g, " ").replace(/\|/g, "\\|").trim()
      )
    );
    const cols = Math.max(...matrix.map((r) => r.length));
    if (cols === 0) return "";
    const norm = matrix.map((r) => {
      const padded = r.slice();
      while (padded.length < cols) padded.push("");
      return padded;
    });
    const header = `| ${norm[0].join(" | ")} |`;
    const sep = `| ${norm[0].map(() => "---").join(" | ")} |`;
    const body = norm.slice(1).map((r) => `| ${r.join(" | ")} |`);
    return `\n\n${[header, sep, ...body].join("\n")}\n\n`;
  }

  function convertCodeBlock(el) {
    const langNode =
      el.querySelector(".code-block-decoration span") ||
      el.querySelector("[class*='language-']");
    let lang = "";
    if (langNode) {
      const cls = langNode.className || "";
      const m = cls.match(/language-([a-zA-Z0-9_+-]+)/);
      lang = m ? m[1] : (langNode.textContent || "").trim().toLowerCase();
      if (lang.includes(" ")) lang = lang.split(/\s+/)[0];
    }
    const codeEl =
      el.querySelector("pre code") || el.querySelector("code") || el.querySelector("pre");
    const codeText = codeEl ? codeEl.textContent || "" : el.textContent || "";
    return `\n\n\`\`\`${lang}\n${codeText.replace(/\n$/, "")}\n\`\`\`\n\n`;
  }

  function convertNode(node, listDepth = 0) {
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || "";
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const el = node;
    if (isHiddenOrThought(el)) return "";
    const tag = el.tagName;

    if (tag === "CODE-BLOCK") return convertCodeBlock(el);
    if (tag === "PRE") {
      const codeEl = el.querySelector("code");
      const cls = (codeEl && codeEl.className) || "";
      const m = cls.match(/language-([a-zA-Z0-9_+-]+)/);
      const lang = m ? m[1] : "";
      const text = (codeEl ? codeEl.textContent : el.textContent) || "";
      return `\n\n\`\`\`${lang}\n${text.replace(/\n$/, "")}\n\`\`\`\n\n`;
    }
    if (tag === "CODE") return `\`${(el.textContent || "").replace(/`/g, "\\`")}\``;
    if (tag === "BR") return "\n";
    if (tag === "HR") return "\n\n---\n\n";
    if (/^H[1-6]$/.test(tag)) {
      return `\n\n${"#".repeat(Number(tag[1]))} ${convertChildren(el, listDepth).trim()}\n\n`;
    }
    if (tag === "P") {
      const inner = convertChildren(el, listDepth).trim();
      return inner ? `\n\n${inner}\n\n` : "";
    }
    if (tag === "STRONG" || tag === "B") {
      const inner = convertChildren(el, listDepth);
      return inner.trim() ? `**${inner}**` : "";
    }
    if (tag === "EM" || tag === "I") {
      const inner = convertChildren(el, listDepth);
      return inner.trim() ? `*${inner}*` : "";
    }
    if (tag === "DEL" || tag === "S") {
      const inner = convertChildren(el, listDepth);
      return inner.trim() ? `~~${inner}~~` : "";
    }
    if (tag === "A") {
      const href = el.getAttribute("href") || "";
      const text = convertChildren(el, listDepth).trim() || href;
      return href ? `[${text}](${href})` : text;
    }
    if (tag === "BLOCKQUOTE") {
      const lines = convertChildren(el, listDepth)
        .trim()
        .split("\n")
        .map((l) => `> ${l}`);
      return `\n\n${lines.join("\n")}\n\n`;
    }
    if (tag === "UL" || tag === "OL") {
      const items = Array.from(el.children)
        .filter((c) => c.tagName === "LI")
        .map((li, idx) => {
          const indent = "  ".repeat(listDepth);
          const prefix = tag === "OL" ? `${idx + 1}. ` : "- ";
          return `${indent}${prefix}${convertChildren(li, listDepth + 1).trim()}`;
        });
      return `\n\n${items.join("\n")}\n\n`;
    }
    if (tag === "TABLE") return convertTable(el);
    return convertChildren(el, listDepth);
  }

  function convertChildren(el, listDepth = 0) {
    let out = "";
    for (const child of el.childNodes) {
      out += convertNode(child, listDepth);
    }
    return out;
  }

  function domToMarkdown(root) {
    if (!root) return "";
    return convertNode(root, 0).replace(/\n{3,}/g, "\n\n").trim();
  }

  /**
   * Extracts clean answer markdown from a `model-response` element, strictly ignoring
   * any `model-thoughts` / expansion panel containers.
   */
  function extractAnswerMarkdown(responseEl) {
    if (!responseEl) return "";
    const candidates = responseEl.querySelectorAll("message-content .markdown, .markdown");
    for (const el of candidates) {
      if (!el.closest(THOUGHT_CONTAINER_SELECTOR)) {
        const md = domToMarkdown(el);
        if (md) return md;
      }
    }
    const msgContent = responseEl.querySelector("message-content");
    if (msgContent && !msgContent.closest(THOUGHT_CONTAINER_SELECTOR)) {
      return domToMarkdown(msgContent);
    }
    return domToMarkdown(responseEl);
  }

  /**
   * Extracts the current active thinking status header (e.g. "Evaluating...") from a model-response.
   */
  function extractThinkingStatus(responseEl) {
    if (!responseEl) return null;
    const thoughtEl = responseEl.querySelector(THOUGHT_CONTAINER_SELECTOR);
    if (!thoughtEl) return null;
    const header =
      thoughtEl.querySelector(
        ".thoughts-header, .thought-title, mat-panel-title, h1, h2, h3, strong, button"
      ) || thoughtEl;
    const raw = (header.textContent || "").replace(/\s+/g, " ").trim();
    if (!raw) return null;
    // Strip generic UI labels
    const cleaned = raw
      .replace(/^(Показать ход мыслей|Скрыть ход мыслей|Show thinking|Hide thinking|Thinking)\s*[:·-]?\s*/i, "")
      .trim();
    if (!cleaned) return null;
    return cleaned.slice(0, 80);
  }

  // --- Chromium/WebView2 native injection ---
  function base64ToUint8Array(b64) {
    const clean = b64.includes(",") ? b64.split(",").pop() : b64;
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  async function waitForSelector(selectors, timeoutMs = 4000) {
    const existing = queryFirst(selectors);
    if (existing) return existing;
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          obs.disconnect();
          resolve(queryFirst(selectors));
        }
      }, timeoutMs);
      const obs = new MutationObserver(() => {
        const found = queryFirst(selectors);
        if (found && !settled) {
          settled = true;
          clearTimeout(timer);
          obs.disconnect();
          resolve(found);
        }
      });
      obs.observe(document.body || document.documentElement, { childList: true, subtree: true });
    });
  }

  function countAttachmentPreviews() {
    const chips = document.querySelectorAll("uploader-file-preview");
    if (chips.length > 0) {
      let vis = 0;
      for (const el of chips) {
        if (isVisible(el)) vis++;
      }
      if (vis > 0) return vis;
    }
    const seen = new Set();
    for (const sel of SELECTORS.attachmentPreview) {
      for (const el of document.querySelectorAll(sel)) {
        if (isVisible(el)) seen.add(el);
      }
    }
    return seen.size;
  }

  function hasVisibleAttachmentSpinner() {
    for (const sel of SELECTORS.attachmentSpinner) {
      try {
        for (const el of document.querySelectorAll(sel)) {
          if (isVisible(el)) return true;
        }
      } catch {
        // ignore
      }
    }
    return false;
  }

  async function waitForAttachmentsReady(prevCount, expectedAdded, timeoutMs) {
    const targetCount = prevCount + Math.max(1, expectedAdded);
    const start = Date.now();
    let anyIncrease = false;
    let stableNoSpinnerSince = 0;

    while (Date.now() - start < timeoutMs) {
      const currentCount = countAttachmentPreviews();
      const spinner = hasVisibleAttachmentSpinner();
      if (currentCount > prevCount) {
        anyIncrease = true;
      }
      if (anyIncrease && !spinner) {
        if (currentCount >= targetCount) {
          if (!stableNoSpinnerSince) stableNoSpinnerSince = Date.now();
          if (Date.now() - stableNoSpinnerSince >= 250) {
            return true;
          }
        } else if (Date.now() - start > 2400) {
          if (!stableNoSpinnerSince) stableNoSpinnerSince = Date.now();
          if (Date.now() - stableNoSpinnerSince >= 350) {
            return true;
          }
        }
      } else {
        stableNoSpinnerSince = 0;
      }
      await sleep(90);
    }
    return anyIncrease && !hasVisibleAttachmentSpinner();
  }

  /**
   * CRITICAL: Prevents Windows native "Open File" dialog from EVER popping up
   * from hidden `gemini-host` when clicking upload controls to mount <input type="file">.
   */
  async function withSuppressedFileDialog(fn) {
    const origClick = HTMLInputElement.prototype.click;
    const origShowPicker = HTMLInputElement.prototype.showPicker;
    let capturedFileInput = null;

    HTMLInputElement.prototype.click = function (...args) {
      if (this && this.type === "file") {
        capturedFileInput = this;
        return;
      }
      return origClick.apply(this, args);
    };

    if (typeof origShowPicker === "function") {
      HTMLInputElement.prototype.showPicker = function (...args) {
        if (this && this.type === "file") {
          capturedFileInput = this;
          return;
        }
        return origShowPicker.apply(this, args);
      };
    }

    try {
      return await fn(() => capturedFileInput);
    } finally {
      await sleep(120);
      HTMLInputElement.prototype.click = origClick;
      if (typeof origShowPicker === "function") {
        HTMLInputElement.prototype.showPicker = origShowPicker;
      }
    }
  }

  function buildDataTransferFromAttachments(attachments) {
    const dt = new DataTransfer();
    for (const att of attachments) {
      const bytes = base64ToUint8Array(att.data_base64 || "");
      const file = new File([bytes], att.name || "file", {
        type: att.mime_type || "application/octet-stream",
      });
      dt.items.add(file);
    }
    return dt;
  }

  async function attachFiles(editor, attachments) {
    if (!attachments || attachments.length === 0) return true;
    const dt = buildDataTransferFromAttachments(attachments);
    const prevCount = countAttachmentPreviews();
    const waitMs = Math.min(45000, 15000 + attachments.length * 6000);

    // 1. Primary strategy: Gemini's native local uploader button strictly inside withSuppressedFileDialog.
    // This triggers Gemini's live <input type="file" multiple accept=""> (supports ALL file types:
    // images, gifs, pdf, code, zip, etc.) with ZERO OS Open File dialog popup.
    const directAttached = await withSuppressedFileDialog(async (getCaptured) => {
      let openedMenu = false;
      const directBtn =
        document.querySelector("button[data-test-id='local-images-files-uploader-button']") ||
        document.querySelector(".hidden-local-file-image-selector-button");

      if (directBtn) {
        directBtn.click();
        await sleep(160);
      } else {
        const trigger = queryFirst(SELECTORS.uploadMenuTrigger);
        if (trigger) {
          trigger.click();
          openedMenu = true;
          await sleep(220);
          const menuBtn =
            document.querySelector("button[data-test-id='local-images-files-uploader-button']") ||
            Array.from(
              document.querySelectorAll(
                ".cdk-overlay-container [role='menuitem'], .cdk-overlay-container button.mat-mdc-menu-item, gem-menu-item[role='menuitem'], [role='menu'] [role='menuitem'], [role='menu'] button"
              )
            ).find((el) => {
              if (!isVisible(el)) return false;
              const t = extractSpacedText(el).toLowerCase();
              return (
                t.includes("загруз") ||
                t.includes("upload") ||
                t.includes("файл") ||
                t.includes("computer")
              );
            });
          if (menuBtn) {
            menuBtn.click();
            await sleep(180);
          }
        }
      }

      const fileInput =
        getCaptured() ||
        document.querySelector("input[type='file'][accept='']") ||
        document.querySelector("images-files-uploader input[type='file']") ||
        queryFirst(SELECTORS.fileInput);

      if (!fileInput) {
        if (openedMenu) closeCdkMenu();
        return false;
      }

      try {
        fileInput.files = dt.files;
        fileInput.dispatchEvent(new Event("input", { bubbles: true }));
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
        if (openedMenu) closeCdkMenu();
        return await waitForAttachmentsReady(prevCount, attachments.length, waitMs);
      } catch (err) {
        console.error("[wdskOverlay] Suppressed file input attach failed:", err);
        if (openedMenu) closeCdkMenu();
        return false;
      }
    });

    if (directAttached) {
      return true;
    }

    // 2. Secondary strategy for pure image attachments: ClipboardEvent('paste')
    const allImages = attachments.every((a) => (a.mime_type || "").startsWith("image/"));
    if (allImages) {
      try {
        editor.focus();
        const pasteEvt = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        });
        if (!pasteEvt.clipboardData || pasteEvt.clipboardData.files.length === 0) {
          Object.defineProperty(pasteEvt, "clipboardData", { value: dt, configurable: true });
        }
        editor.dispatchEvent(pasteEvt);

        const quickPaste = await waitForAttachmentsReady(prevCount, attachments.length, 2200);
        if (quickPaste) return true;
        if (countAttachmentPreviews() > prevCount) {
          return await waitForAttachmentsReady(prevCount, attachments.length, waitMs);
        }
      } catch (err) {
        console.error("[wdskOverlay] Paste attach failed:", err);
      }
    }

    // 3. Tertiary fallback: Synthetic DragEvent on .xap-uploader-dropzone / editor
    try {
      const dropTarget = queryFirst(SELECTORS.dropZone) || editor;
      editor.focus();
      for (const evtType of ["dragenter", "dragover", "drop"]) {
        const dragEvt = new DragEvent(evtType, {
          bubbles: true,
          cancelable: true,
          dataTransfer: dt,
        });
        if (!dragEvt.dataTransfer || dragEvt.dataTransfer.files.length === 0) {
          Object.defineProperty(dragEvt, "dataTransfer", { value: dt, configurable: true });
        }
        dropTarget.dispatchEvent(dragEvt);
        await sleep(30);
      }
      return await waitForAttachmentsReady(prevCount, attachments.length, waitMs);
    } catch (err) {
      console.error("[wdskOverlay] DragEvent attach failed:", err);
      return false;
    }
  }

  // --- Dynamic Model & Reasoning Switcher ---
  function isAutoLabel(name) {
    if (!name) return true;
    const low = name.trim().toLowerCase();
    return low === "" || low === "auto" || low === "авто" || low === "gemini" || low === "default";
  }

  function findModelSwitcherTrigger() {
    const isExcluded = (el, allowMenuWord = false) => {
      const aria = (el.getAttribute("aria-label") || "").toLowerCase();
      return (
        aria.includes("upload") ||
        aria.includes("загруз") ||
        aria.includes("добав") ||
        aria.includes("mic") ||
        aria.includes("микроф") ||
        aria.includes("голосовой") ||
        aria.includes("send") ||
        aria.includes("отправ") ||
        aria.includes("tools") ||
        aria.includes("инструмент") ||
        (!allowMenuWord && (aria.includes("menu") || aria.includes("меню")))
      );
    };

    for (let i = 0; i < SELECTORS.modelSwitcherTrigger.length; i++) {
      const sel = SELECTORS.modelSwitcherTrigger[i];
      const isExplicitModelSel = i < 5;
      const candidates = document.querySelectorAll(sel);
      for (const el of candidates) {
        if (!isVisible(el) || isExcluded(el, isExplicitModelSel)) continue;
        const text = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (text.length > 0 && text.length <= 48) {
          return el;
        }
      }
    }

    // Fallback for newer Gemini Agent / input-bar layouts: look for a menu/dropdown button inside the editor's input container
    const editor = queryFirst(SELECTORS.editor);
    const inputRoot =
      editor &&
      (editor.closest("[data-test-id='prompt-input'], input-area-v2, .input-area, .input-area-container, form, [class*='input-box'], [class*='composer']") ||
        editor.parentElement?.parentElement?.parentElement);
    if (inputRoot) {
      const btns = inputRoot.querySelectorAll("button");
      for (const btn of btns) {
        if (!isVisible(btn) || isExcluded(btn, false)) continue;
        const hasPopup =
          btn.getAttribute("aria-haspopup") === "menu" ||
          btn.getAttribute("aria-haspopup") === "listbox" ||
          btn.hasAttribute("aria-expanded");
        const text = (btn.textContent || "")
          .replace(/keyboard_arrow_down|arrow_drop_down|expand_more/gi, "")
          .replace(/\s+/g, " ")
          .trim();
        if (hasPopup && text.length >= 2 && text.length <= 36) {
          return btn;
        }
      }
    }
    return null;
  }

  function extractSpacedText(el) {
    if (!el) return "";
    // Prefer innerText which inserts spaces/newlines between sibling spans, fallback to TreeWalker
    const inner = (el.innerText || "").trim();
    if (inner) {
      return inner.replace(/\s+/g, " ").trim();
    }
    const parts = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const parentTag = node.parentElement ? node.parentElement.tagName : "";
      if (parentTag === "MAT-ICON" || parentTag === "SVG" || parentTag === "STYLE") continue;
      const t = (node.nodeValue || "").trim();
      if (t) parts.push(t);
    }
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }

  function parseTriggerText(rawText) {
    const clean = (rawText || "")
      .replace(/keyboard_arrow_down|arrow_drop_down|expand_more|check|spark/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!clean) {
      return {
        triggerLabel: null,
        modelName: null,
        reasoningLevel: null,
        isAuto: true,
      };
    }

    // Match reasoning level token at the end (works for both "Neon Высокий" and glued "NeonВысокий",
    // and works for Cyrillic where JS \b does not match)
    const levelRegex =
      /(?:^|[\s·\-–|:(]|(?<=[a-zA-Z0-9]))(Extra\s+High|Очень\s+высокий|Максимальный|Высокий|Средний|Низкий|Быстрый|Думающий|Thinking|Medium|High|Fast|Low)\s*\)?$/i;
    const match = clean.match(levelRegex);
    let modelName = clean;
    let reasoningLevel = null;

    if (match && match[1]) {
      const idx = match.index + match[0].toLowerCase().lastIndexOf(match[1].toLowerCase());
      const candidateModel = clean
        .slice(0, idx)
        .replace(/[\s·\-–|:(]+$/g, "")
        .trim();
      if (candidateModel.length > 0) {
        modelName = candidateModel;
        reasoningLevel = match[1].replace(/\s+/g, " ").trim();
      }
    }

    const formattedTrigger = reasoningLevel
      ? `${modelName} (${reasoningLevel})`
      : modelName;

    return {
      triggerLabel: formattedTrigger,
      modelName,
      reasoningLevel,
      isAuto: isAutoLabel(modelName),
    };
  }

  function clickElementReliably(el) {
    if (!el) return;
    try {
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
      el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
    } catch {
      // ignore synthetic pointer/mouse fallback errors
    }
    el.click();
  }

  function isReasoningLabel(label) {
    if (!label) return false;
    return /^(Extra\s+High|Очень\s+высокий|Максимальный|Высокий|Средний|Низкий|Быстрый|Думающий|Thinking|Medium|High|Fast|Low|Max|Minimal|Минимальный|Выкл|Off)$/i.test(
      label.trim()
    );
  }

  function closeCdkMenu() {
    for (const shield of document.querySelectorAll(".popover-click-shield, .cdk-overlay-backdrop")) {
      if (isVisible(shield)) {
        shield.click();
      }
    }
    const esc = new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      bubbles: true,
      cancelable: true,
    });
    if (document.activeElement && document.activeElement !== document.body) {
      document.activeElement.dispatchEvent(esc);
    }
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true })
    );
  }

  function findOpenCdkMenu() {
    for (const sel of SELECTORS.cdkMenuPanel) {
      const panels = document.querySelectorAll(sel);
      for (let i = panels.length - 1; i >= 0; i--) {
        if (isVisible(panels[i])) return panels[i];
      }
    }
    return null;
  }

  function extractMenuItemText(el) {
    // Gemini gem-menu-item & React Base UI menuitem layout
    const labelContainer = el.querySelector(".label-container") || el;
    const rawLines = (labelContainer.innerText || labelContainer.textContent || "")
      .split("\n")
      .map((l) =>
        l
          .replace(/^(?:check_small|check|done|lock|arrow_right|chevron_right|keyboard_arrow_right)\s+/i, "")
          .replace(/\s+(?:check_small|check|done|lock|arrow_right|chevron_right|keyboard_arrow_right)$/i, "")
          .replace(/\s+/g, " ")
          .trim()
      )
      .filter(
        (l) =>
          l &&
          !/^(check_small|check|done|arrow_right|chevron_right|keyboard_arrow_right|lock|upgrade|Выбрано|Selected)$/i.test(
            l
          )
      );

    if (rawLines.length >= 2) {
      const first = rawLines[0];
      const second = rawLines[1];
      // In Gemini's redesigned mode menu, items like "Глубокий анализ \n Neon" or "Повседневные дела \n Гелий"
      // put the category description first and the short model name second; whereas "Авто \n Адаптируется..."
      // puts the short name first and long description second.
      const secondIsShortModel =
        second.length <= 20 &&
        second.split(/\s+/).length <= 2 &&
        first.length > second.length &&
        !isAutoLabel(first);
      if (secondIsShortModel) {
        return { name: second, description: first.slice(0, 120) };
      }
      return { name: first, description: second.slice(0, 120) };
    }

    const titleNode = el.querySelector(
      ".mode-title, .title, .gds-label-l, .mdc-list-item__primary-text, [data-test-id*='title'], strong, h3, h4"
    );
    const descNode = el.querySelector(
      ".mode-desc, .subtitle, .description, .gds-body-s, .mdc-list-item__secondary-text, p"
    );
    let name = titleNode ? extractSpacedText(titleNode) : rawLines[0] || "";
    let description = descNode ? extractSpacedText(descNode) : "";

    return {
      name: name.replace(/\s+/g, " ").trim(),
      description: description ? description.replace(/\s+/g, " ").trim().slice(0, 120) : null,
    };
  }

  function isElementSelected(el) {
    if (!el) return false;
    const ariaChecked = el.getAttribute("aria-checked");
    if (ariaChecked === "true") return true;
    if (ariaChecked === "false") return false;
    if (el.getAttribute("aria-selected") === "true") return true;
    if (el.getAttribute("aria-pressed") === "true") return true;
    const cls = el.className || "";
    if (typeof cls === "string" && /\b(selected|checked|mat-button-toggle-checked)\b/i.test(cls)) {
      return true;
    }
    const checkIcon = el.querySelector(
      "mat-icon[fonticon='check'], mat-icon[data-mat-icon-name='check'], gem-icon[aria-label='Выбрано'], gem-icon[aria-label='Selected'], .check-icon, [data-test-id*='selected']"
    );
    if (checkIcon && isVisible(checkIcon)) return true;
    return false;
  }

  function parseReasoningItemLabel(el) {
    const labelContainer = el.querySelector(".label-container") || el;
    const lines = (labelContainer.innerText || labelContainer.textContent || "")
      .split("\n")
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter((l) => l && !/^(check|done|Выбрано|Selected)$/i.test(l));
    if (lines.length > 0) return lines[0];
    return extractSpacedText(el).split(/\s+/)[0] || "";
  }

  function findReasoningSubmenuTrigger(panel) {
    const items = panel.querySelectorAll("gem-menu-item[role='menuitem'], [role='menuitem'][aria-haspopup]");
    for (const el of items) {
      if (!isVisible(el)) continue;
      const hasPopup =
        el.getAttribute("aria-haspopup") === "true" ||
        el.getAttribute("aria-haspopup") === "menu" ||
        Boolean(el.getAttribute("aria-controls"));
      const text = extractSpacedText(el).toLowerCase();
      if (
        hasPopup ||
        text.includes("рассужд") ||
        text.includes("reason") ||
        text.includes("think")
      ) {
        return el;
      }
    }
    return null;
  }

  async function openAndReadReasoningSubmenu(panel) {
    const subTrigger = findReasoningSubmenuTrigger(panel);
    if (!subTrigger) return [];

    const controlsId = subTrigger.getAttribute("aria-controls");
    subTrigger.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
    subTrigger.dispatchEvent(new PointerEvent("pointerenter", { bubbles: true }));
    subTrigger.click();
    await sleep(220);

    let subMenu = controlsId ? document.getElementById(controlsId) : null;
    if (!subMenu || !isVisible(subMenu)) {
      const menus = document.querySelectorAll("gem-menu[role='menu'], [role='menu']");
      for (const m of menus) {
        if (m !== panel && isVisible(m) && m.getAttribute("data-test-id") !== "gem-mode-menu") {
          subMenu = m;
          break;
        }
      }
    }
    if (!subMenu) return [];

    const levels = [];
    const seen = new Set();
    const subItems = subMenu.querySelectorAll("gem-menu-item[role='menuitemradio'], [role='menuitemradio'], [role='menuitem']");
    subItems.forEach((el, idx) => {
      if (!isVisible(el)) return;
      const label = parseReasoningItemLabel(el);
      if (!label || label.length > 32) return;
      const low = label.toLowerCase();
      if (seen.has(low)) return;
      seen.add(low);
      levels.push({
        id: `sub:${idx}:${low}`,
        label,
        selected: isElementSelected(el),
        _el: el,
      });
    });
    return levels;
  }

  function parseCdkModelsPanel(panel, triggerInfo, submenuReasoningLevels = []) {
    const models = [];
    const globalReasoningLevels = [...submenuReasoningLevels];
    const seenReasoning = new Set(globalReasoningLevels.map((r) => r.label.toLowerCase()));

    // 1. Inline reasoning toggle group / segmented buttons inside panel (alternative Gemini layout)
    const toggleContainers = panel.querySelectorAll(
      "[role='radiogroup'], mat-button-toggle-group, .reasoning-selector, .thinking-level-selector"
    );
    for (const group of toggleContainers) {
      const btns = group.querySelectorAll("button, [role='radio'], mat-button-toggle");
      btns.forEach((btn, idx) => {
        if (!isVisible(btn)) return;
        const label = extractSpacedText(btn);
        if (!label || label.length > 32) return;
        const low = label.toLowerCase();
        if (seenReasoning.has(low)) return;
        seenReasoning.add(low);
        globalReasoningLevels.push({
          id: `r:${idx}:${low}`,
          label,
          selected: isElementSelected(btn),
          _el: btn,
        });
      });
    }

    // 2. Collect top-level model items (exclude items inside nested reasoning submenu!)
    let itemEls = Array.from(
      panel.querySelectorAll(
        "gem-menu-item[data-mode-id], [data-test-id^='bard-mode-option-'], [role='menuitemradio'], [role='menuitem'], [role='option'], button.mat-mdc-menu-item, .bard-mode-list-button"
      )
    ).filter((el) => {
      const ownerMenu = el.closest("gem-menu[role='menu'], [role='menu']");
      if (ownerMenu && ownerMenu !== panel && panel.contains(ownerMenu)) {
        return false; // belongs to nested submenu (e.g. reasoning levels)
      }
      return true;
    });

    if (itemEls.length === 0) {
      itemEls = Array.from(panel.querySelectorAll("button, [role='button'], a"));
    }

    const seenKeys = new Set();
    itemEls.forEach((el, idx) => {
      if (!isVisible(el)) return;
      if (el.closest("[role='radiogroup'], mat-button-toggle-group")) return;

      // Skip the "Уровень рассуждений" submenu opener itself
      if (
        el.getAttribute("aria-haspopup") === "true" ||
        el.getAttribute("aria-haspopup") === "menu"
      ) {
        return;
      }

      const rawTestId = el.getAttribute("data-test-id") || "";
      const modeId =
        el.getAttribute("data-mode-id") ||
        (rawTestId.startsWith("bard-mode-option-")
          ? rawTestId.slice("bard-mode-option-".length)
          : null);
      const { name, description } = extractMenuItemText(el);
      if (!name || name.length > 64) return;

      if (!modeId && isReasoningLabel(name) && !description) {
        const low = name.toLowerCase();
        if (!seenReasoning.has(low)) {
          seenReasoning.add(low);
          globalReasoningLevels.push({
            id: `r:${idx}:${low}`,
            label: name,
            selected: isElementSelected(el),
            _el: el,
          });
        }
        return;
      }

      const key = modeId || name.toLowerCase();
      if (seenKeys.has(key)) return;
      seenKeys.add(key);

      const isUpsell = Boolean(modeId && modeId.toLowerCase().startsWith("upsell_"));
      const disabled =
        isUpsell ||
        el.disabled === true ||
        el.getAttribute("aria-disabled") === "true" ||
        el.classList.contains("mat-mdc-menu-item-disabled");

      const itemReasoning = [];
      const subBtns = el.querySelectorAll("button, [role='radio']");
      subBtns.forEach((sb, sIdx) => {
        if (sb === el || !isVisible(sb)) return;
        const sLabel = extractSpacedText(sb);
        if (!sLabel || sLabel.length > 24 || sLabel === name) return;
        itemReasoning.push({
          id: `sr:${sIdx}:${sLabel.toLowerCase()}`,
          label: sLabel,
          selected: isElementSelected(sb),
          _el: sb,
        });
      });

      models.push({
        id: modeId || `m:${idx}:${name.toLowerCase()}`,
        name,
        description: isUpsell && description ? `${description} · Ultra` : description,
        selected: isElementSelected(el),
        disabled,
        reasoning_levels: itemReasoning,
        _el: el,
      });
    });

    if (globalReasoningLevels.length > 0) {
      for (const m of models) {
        if (m.reasoning_levels.length === 0 && !isAutoLabel(m.name) && !m.disabled) {
          m.reasoning_levels = globalReasoningLevels.map((r) => ({ ...r }));
        }
      }
    }

    const activeModel =
      models.find((m) => m.selected) ||
      (triggerInfo.modelName
        ? models.find((m) => m.name.toLowerCase() === triggerInfo.modelName.toLowerCase())
        : null) ||
      null;
    const activeReasoningObj =
      (activeModel && activeModel.reasoning_levels.find((r) => r.selected)) ||
      globalReasoningLevels.find((r) => r.selected) ||
      null;

    const resolvedName =
      (activeModel && activeModel.name) || triggerInfo.modelName || null;
    const resolvedReasoning =
      (activeReasoningObj && activeReasoningObj.label) || triggerInfo.reasoningLevel || null;
    const isAuto =
      isAutoLabel(resolvedName) ||
      (models.length <= 1 && (!resolvedName || isAutoLabel(resolvedName)));

    const formattedTrigger =
      resolvedName && !isAuto && resolvedReasoning
        ? `${resolvedName} (${resolvedReasoning})`
        : resolvedName || triggerInfo.triggerLabel;

    return {
      state: {
        active_model_id: activeModel ? activeModel.id : null,
        active_model_name: resolvedName,
        active_reasoning_level: isAuto ? null : resolvedReasoning,
        trigger_label: formattedTrigger,
        is_auto: isAuto,
        models: models.map(({ _el, reasoning_levels, ...rest }) => ({
          ...rest,
          reasoning_levels: reasoning_levels.map(({ _el: _rEl, ...rRest }) => rRest),
        })),
      },
      rawModels: models,
      rawGlobalReasoning: globalReasoningLevels,
    };
  }

  async function handleGetModels() {
    if (detectAuthState() !== "logged_in") {
      return false;
    }
    if (uiMenuBusy || activeStream) {
      console.info("[wdskOverlay][models] Skipped get_models (busy/streaming)");
      emitToRust({ type: "models_list", ...lastKnownModelsState });
      return lastKnownModelsState.models.length > 0;
    }
    const trigger = findModelSwitcherTrigger();
    if (!trigger) {
      console.info("[wdskOverlay][models] Model switcher trigger not found in DOM");
      emitToRust({ type: "models_list", ...lastKnownModelsState });
      return false;
    }

    uiMenuBusy = true;
    try {
      const triggerInfo = parseTriggerText(extractSpacedText(trigger));
      let panel = findOpenCdkMenu();
      if (!panel) {
        trigger.click();
        panel = await waitForVisibleSelector(SELECTORS.cdkMenuPanel, 1800);
      }
      if (!panel) {
        console.info("[wdskOverlay][models] Menu panel did not open after click");
        closeCdkMenu();
        emitToRust({ type: "models_list", ...lastKnownModelsState });
        return false;
      }
      await sleep(150);
      const subReasoning = await openAndReadReasoningSubmenu(panel);
      const parsed = parseCdkModelsPanel(panel, triggerInfo, subReasoning);
      console.info(
        "[wdskOverlay][models] Parsed models:",
        JSON.stringify({
          trigger: triggerInfo.triggerLabel,
          active: parsed.state.active_model_name,
          reasoning: parsed.state.active_reasoning_level,
          is_auto: parsed.state.is_auto,
          count: parsed.state.models.length,
          names: parsed.state.models.map((m) => m.name),
          levels: subReasoning.map((r) => `${r.label}${r.selected ? "*" : ""}`),
        })
      );
      closeCdkMenu();
      await sleep(100);
      if (parsed.state.models.length === 0) {
        emitToRust({ type: "models_list", ...lastKnownModelsState });
        return false;
      }
      lastKnownModelsState = parsed.state;
      syncState.models.done = true;
      emitToRust({ type: "models_list", ...parsed.state });
      pushStatus();
      return true;
    } catch (err) {
      console.error("[wdskOverlay][models] get_models failed:", err);
      closeCdkMenu();
      emitToRust({ type: "models_list", ...lastKnownModelsState });
      return false;
    } finally {
      uiMenuBusy = false;
    }
  }

  async function handleSelectModel(modelId, reasoningLevel) {
    if (uiMenuBusy || activeStream) {
      console.info("[wdskOverlay][models] Skipped select_model (busy/streaming)");
      return;
    }
    const trigger = findModelSwitcherTrigger();
    if (!trigger) {
      console.info("[wdskOverlay][models] Trigger not found for select_model");
      return;
    }

    uiMenuBusy = true;
    try {
      const beforeInfo = parseTriggerText(extractSpacedText(trigger));
      trigger.click();
      let panel = await waitForVisibleSelector(SELECTORS.cdkMenuPanel, 1800);
      if (!panel) {
        closeCdkMenu();
        return;
      }
      await sleep(140);

      const parsed = parseCdkModelsPanel(panel, beforeInfo);
      const targetModel = parsed.rawModels.find(
        (m) => m.id === modelId || m.name.toLowerCase() === String(modelId || "").toLowerCase()
      );
      if (targetModel && targetModel._el && !targetModel.disabled && !targetModel.selected) {
        console.info("[wdskOverlay][models] Clicking model:", targetModel.name);
        targetModel._el.click();
        await sleep(260);
      }

      if (reasoningLevel) {
        panel = findOpenCdkMenu();
        if (!panel) {
          const trig2 = findModelSwitcherTrigger();
          if (trig2) {
            trig2.click();
            panel = await waitForVisibleSelector(SELECTORS.cdkMenuPanel, 1500);
            await sleep(140);
          }
        }
        if (panel) {
          const subLevels = await openAndReadReasoningSubmenu(panel);
          const freshInfo = parseTriggerText(extractSpacedText(findModelSwitcherTrigger()));
          const parsed2 = parseCdkModelsPanel(panel, freshInfo, subLevels);
          const wantedLow = String(reasoningLevel).toLowerCase();
          let targetReasoning = parsed2.rawGlobalReasoning.find(
            (r) => r.id === reasoningLevel || r.label.toLowerCase() === wantedLow
          );
          if (!targetReasoning) {
            for (const m of parsed2.rawModels) {
              const found = m.reasoning_levels.find(
                (r) => r.id === reasoningLevel || r.label.toLowerCase() === wantedLow
              );
              if (found) {
                targetReasoning = found;
                break;
              }
            }
          }
          if (targetReasoning && targetReasoning._el) {
            console.info("[wdskOverlay][models] Clicking reasoning level:", targetReasoning.label);
            targetReasoning._el.click();
            await sleep(220);
          }
        }
      }

      closeCdkMenu();
      await sleep(220);

      // Re-scan menu state to guarantee accurate models + reasoning_levels after switching
      const updatedTrigger = findModelSwitcherTrigger();
      const afterInfo = parseTriggerText(extractSpacedText(updatedTrigger));
      if (updatedTrigger) {
        updatedTrigger.click();
        const refreshPanel = await waitForVisibleSelector(SELECTORS.cdkMenuPanel, 1500);
        if (refreshPanel) {
          await sleep(120);
          const subLevels = await openAndReadReasoningSubmenu(refreshPanel);
          const refreshed = parseCdkModelsPanel(refreshPanel, afterInfo, subLevels);
          lastKnownModelsState = refreshed.state;
        }
        closeCdkMenu();
        await sleep(80);
      }

      console.info(
        "[wdskOverlay][models] Selection complete:",
        JSON.stringify({
          trigger: lastKnownModelsState.trigger_label,
          model: lastKnownModelsState.active_model_name,
          reasoning: lastKnownModelsState.active_reasoning_level,
          is_auto: lastKnownModelsState.is_auto,
        })
      );

      emitToRust({ type: "models_list", ...lastKnownModelsState });
      pushStatus();
    } catch (err) {
      console.error("[wdskOverlay][models] select_model failed:", err);
      closeCdkMenu();
    } finally {
      uiMenuBusy = false;
    }
  }

  /**
   * Instantaneous whole-text insertion in Chromium WebView2 (zero per-character typing or sleep).
   */
  function insertTextInstant(editor, text) {
    if (!text) return;
    editor.focus();
    const sel = window.getSelection();
    if (sel) {
      const range = document.createRange();
      range.selectNodeContents(editor);
      sel.removeAllRanges();
      sel.addRange(range);
    }

    let ok = false;
    try {
      ok = document.execCommand("insertText", false, text);
    } catch {
      ok = false;
    }

    if (!ok || (editor.textContent || "").trim() !== text.trim()) {
      editor.textContent = text;
      editor.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          cancelable: true,
          inputType: "insertText",
          data: text,
        })
      );
    }
  }

  function extractCleanUiText(el) {
    if (!el) return "";
    const clone = el.cloneNode(true);
    if (clone && clone.querySelectorAll) {
      for (const rm of clone.querySelectorAll("mat-icon, gem-icon, svg, .cdk-visually-hidden, .visually-hidden")) {
        rm.remove();
      }
    }
    return (clone.textContent || "").replace(/\s+/g, " ").trim();
  }

  let loginBannerDismissed = false;

  function detectAuthState() {
    if (window.location.hostname.includes("accounts.google.com")) {
      return "needs_login";
    }

    // 1. Strict guest / login markers (never match logged-in SignOutOptions or myaccount links)
    for (const sel of SELECTORS.loginMarkers) {
      try {
        for (const el of document.querySelectorAll(sel)) {
          if (isVisible(el)) return "needs_login";
        }
      } catch {
        // ignore
      }
    }

    const topCtas = document.querySelectorAll("a, button");
    for (const el of topCtas) {
      if (!isVisible(el)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.top < 0 || rect.top >= 140) continue;
      const href = (el.getAttribute("href") || "").toLowerCase();
      if (href.includes("signoutoptions") || href.includes("myaccount.google.com")) continue;
      const txt = extractCleanUiText(el).toLowerCase();
      if (txt === "войти" || txt === "sign in" || txt === "log in") {
        return "needs_login";
      }
    }

    // 2. Positive logged-in markers (Google Account profile link, avatar, or sidebar chats)
    for (const sel of SELECTORS.loggedInMarkers) {
      try {
        for (const el of document.querySelectorAll(sel)) {
          if (isVisible(el)) return "logged_in";
        }
      } catch {
        // ignore
      }
    }

    const avatars = document.querySelectorAll("img[src*='lh3.googleusercontent.com']");
    for (const img of avatars) {
      if (!isVisible(img)) continue;
      const rect = img.getBoundingClientRect();
      if (rect.top >= 0 && rect.top < 160 && rect.width >= 20 && rect.width <= 64) {
        return "logged_in";
      }
    }

    // 3. Fail-open after hydration grace period if editor is mounted and no guest signal appeared
    const editor = queryFirst(SELECTORS.editor);
    if (editor && performance.now() - pageMountedAt >= HYDRATION_GRACE_MS) {
      return "logged_in";
    }

    return "hydrating";
  }

  function detectNeedsLogin() {
    return detectAuthState() === "needs_login";
  }

  function syncLoginBanner(needsLogin) {
    const existing = document.getElementById(BANNER_ID);
    if (!needsLogin) {
      loginBannerDismissed = false;
      if (existing) existing.remove();
      return;
    }
    if (loginBannerDismissed || existing || !document.body) return;
    document.body.appendChild(
      buildLoginBannerEl(() => {
        loginBannerDismissed = true;
      })
    );
  }

  // --- Status, Chats & History ---
  function computeStatus() {
    const editor = queryFirst(SELECTORS.editor);
    const authState = detectAuthState();
    const needsLogin = authState === "needs_login";
    const geminiReady = authState === "logged_in" && Boolean(editor);
    syncLoginBanner(needsLogin);

    const titleEl = queryFirst(SELECTORS.activeChatTitle);
    const activeTitle =
      (titleEl && extractCleanUiText(titleEl)) ||
      document.title.replace(/\s*[-–|]\s*Google Gemini$/i, "").trim() ||
      "Gemini";

    let modelFields = {};
    if (geminiReady) {
      try {
        const trigger = findModelSwitcherTrigger();
        if (trigger) {
          const triggerInfo = parseTriggerText(extractSpacedText(trigger));
          if (triggerInfo.modelName) {
            const sameModelAsKnown =
              lastKnownModelsState.active_model_name &&
              lastKnownModelsState.active_model_name.toLowerCase() ===
                triggerInfo.modelName.toLowerCase();
            const resolvedReasoning = triggerInfo.isAuto
              ? null
              : triggerInfo.reasoningLevel ||
                (sameModelAsKnown ? lastKnownModelsState.active_reasoning_level : null);
            modelFields = {
              active_model_name: triggerInfo.modelName,
              active_reasoning_level: resolvedReasoning,
              is_auto_model: triggerInfo.isAuto,
            };
          }
        }
      } catch (err) {
        console.error("[wdskOverlay][models] computeStatus trigger parse error:", err);
      }
    }

    return {
      type: "status",
      gemini_ready: geminiReady,
      needs_login: needsLogin,
      busy: Boolean(activeStream),
      active_chat_title: activeTitle,
      url: window.location.href,
      active_request_id: activeStream ? activeStream.requestId : null,
      ...modelFields,
    };
  }

  function pushStatus() {
    emitToRust(computeStatus());
  }

  function extractUserQueryText(node) {
    // 1. Prefer explicit visible query lines (note: Gemini puts aria-hidden="true" on visible text
    //    while keeping a duplicate "Ваш запрос ..." in .cdk-visually-hidden for screen readers)
    const lines = Array.from(node.querySelectorAll(".query-text-line"))
      .filter((el) => !el.closest(".cdk-visually-hidden, .visually-hidden, .sr-only"))
      .map((el) => (el.innerText || el.textContent || "").trim())
      .filter(Boolean);
    if (lines.length > 0) {
      return lines.join("\n").trim();
    }

    // 2. Fallback: clone query container and strip ONLY visually-hidden screen-reader & icon nodes
    const textEl =
      node.querySelector(".query-text") ||
      node.querySelector(".user-query-bubble-with-background") ||
      node.querySelector("p") ||
      node;
    const clone = textEl.cloneNode(true);
    if (clone && clone.querySelectorAll) {
      for (const hidden of clone.querySelectorAll(
        ".cdk-visually-hidden, .visually-hidden, .sr-only, button, mat-icon, gem-icon, svg"
      )) {
        hidden.remove();
      }
    }
    return (clone.textContent || "")
      .replace(/^\s*(?:Ваш запрос|You said)\s*[:：]?\s*/i, "")
      .replace(/\s+\n/g, "\n")
      .trim();
  }

  function extractHistory() {
    const nodes = document.querySelectorAll(MESSAGE_NODE_SELECTOR);
    const messages = [];
    for (const node of nodes) {
      if (isUserQueryNode(node)) {
        const text = extractUserQueryText(node);
        if (text) {
          messages.push({ role: "user", markdown: text });
        }
      } else if (isModelResponseNode(node)) {
        const md = extractAnswerMarkdown(node);
        if (md) {
          messages.push({ role: "model", markdown: md });
        }
      }
    }
    const recent = messages.slice(-24);
    emitToRust({ type: "history", messages: recent });
    return recent;
  }

  function findSidebarChatElements() {
    const raw = queryAllMerged(SELECTORS.sidebarChats);
    const items = [];
    const seen = new Set();
    for (const node of raw) {
      const clickable =
        node.closest("a[href], button, [role='button'], [data-test-id='conversation']") || node;
      if (seen.has(clickable)) continue;
      const href = clickable.getAttribute && clickable.getAttribute("href");
      if (href && (href === "/app" || href === "/app/" || href.endsWith("/app"))) continue;
      const titleNode = clickable.querySelector(".conversation-title") || clickable;
      const title = extractCleanUiText(titleNode);
      if (!title || title.length < 1) continue;
      seen.add(clickable);
      items.push({ el: clickable, title, href: clickable.href || href || "" });
    }
    return items;
  }

  function isSidebarExpanded() {
    const toggle = queryFirst(SELECTORS.sidebarToggle);
    if (toggle && toggle.getAttribute("aria-expanded") === "true") {
      return true;
    }
    const nav = document.querySelector(
      "bard-sidenav, side-navigation-v2, conversations-list, [data-test-id='side-nav']"
    );
    if (nav && isVisible(nav)) {
      const rect = nav.getBoundingClientRect();
      if (rect.width >= 140) return true;
    }
    return false;
  }

  let chatsExtractPromise = null;

  async function extractSidebarChats(options = {}) {
    if (detectAuthState() !== "logged_in") {
      return [];
    }
    if (chatsExtractPromise) {
      return chatsExtractPromise;
    }

    chatsExtractPromise = (async () => {
      let items = findSidebarChatElements();
      if (items.length === 0 && options.allowToggle !== false && !isSidebarExpanded()) {
        const toggle = queryFirst(SELECTORS.sidebarToggle);
        if (toggle) {
          toggle.click();
          await sleep(300);
          items = findSidebarChatElements();
        }
      }

      const chats = [];
      const seenKeys = new Set();
      for (let i = 0; i < items.length; i++) {
        const { title, href } = items[i];
        let fullUrl = "";
        if (href) {
          try {
            fullUrl = new URL(href, window.location.origin).toString();
          } catch {
            fullUrl = "";
          }
        }
        const idMatch = fullUrl.match(/\/app\/([^/?#]+)/);
        const id = idMatch ? idMatch[1] : `dom:${i}:${title.slice(0, 32)}`;
        const url = fullUrl || id;
        const dedupeKey = fullUrl || title;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);

        chats.push({
          id,
          title: title.slice(0, 80),
          url,
        });
        if (chats.length >= 40) break;
      }

      if (chats.length > 0) {
        syncState.chats.done = true;
      }
      if (chats.length > 0 || !options.skipEmptyEmit) {
        emitToRust({ type: "chats_list", chats });
      }
      return chats;
    })().finally(() => {
      chatsExtractPromise = null;
    });

    return chatsExtractPromise;
  }

  function getHistoryDomSignature() {
    const nodes = document.querySelectorAll(MESSAGE_NODE_SELECTOR);
    if (nodes.length === 0) return "0";
    const first = (nodes[0].textContent || "").trim().slice(0, 48);
    const last = (nodes[nodes.length - 1].textContent || "").trim().slice(0, 48);
    return `${nodes.length}|${first}|${last}`;
  }

  let selectChatSeq = 0;

  async function handleSelectChat(url, id) {
    if (!url && !id) return;
    const mySeq = ++selectChatSeq;

    let items = findSidebarChatElements();
    if (items.length === 0) {
      const toggle = queryFirst(SELECTORS.sidebarToggle);
      if (toggle) {
        toggle.click();
        await sleep(220);
        items = findSidebarChatElements();
      }
    }

    const match = items.find((item, idx) => {
      if (item.href && url) {
        try {
          if (new URL(item.href, window.location.origin).toString() === url) return true;
        } catch {
          // ignore
        }
      }
      const domKey = `dom:${idx}:${item.title.slice(0, 32)}`;
      return domKey === url || domKey === id;
    });

    const prevSig = getHistoryDomSignature();
    const prevUrl = window.location.href;
    const sameChat = Boolean(url && prevUrl === url);

    if (match) {
      match.el.click();
    } else if (url && url.startsWith("http")) {
      window.location.href = url;
      return;
    }

    if (sameChat && document.querySelectorAll(MESSAGE_NODE_SELECTOR).length > 0) {
      pushStatus();
      extractHistory();
      return;
    }

    // Reactive wait: fire the exact moment Gemini renders the selected chat's DOM
    await new Promise((resolve) => {
      let settled = false;
      let stableTimer = null;
      let lastSeenSig = prevSig;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(hardTimer);
        clearInterval(pollTimer);
        if (stableTimer) clearTimeout(stableTimer);
        obs.disconnect();
        resolve();
      };

      const check = () => {
        if (mySeq !== selectChatSeq) {
          done();
          return;
        }
        const curSig = getHistoryDomSignature();
        const count = document.querySelectorAll(MESSAGE_NODE_SELECTOR).length;
        const urlChanged = window.location.href !== prevUrl || (url && window.location.href === url);
        if (count > 0 && curSig !== prevSig && urlChanged) {
          if (curSig !== lastSeenSig || !stableTimer) {
            lastSeenSig = curSig;
            if (stableTimer) clearTimeout(stableTimer);
            stableTimer = setTimeout(done, 110);
          }
        }
      };

      const obs = new MutationObserver(check);
      obs.observe(document.body, { childList: true, subtree: true });
      const pollTimer = setInterval(check, 80);
      const hardTimer = setTimeout(done, 6000);
      check();
    });

    if (mySeq !== selectChatSeq) return;
    // Sync active model/reasoning from the newly opened chat's trigger pill
    try {
      const trig = findModelSwitcherTrigger();
      if (trig) {
        const info = parseTriggerText(extractSpacedText(trig));
        if (info.modelName) {
          lastKnownModelsState = {
            ...lastKnownModelsState,
            active_model_name: info.modelName,
            active_reasoning_level: info.isAuto ? null : info.reasoningLevel || lastKnownModelsState.active_reasoning_level,
            trigger_label: info.triggerLabel,
            is_auto: info.isAuto,
          };
        }
      }
    } catch {
      // ignore
    }
    pushStatus();
    extractHistory();
  }

  async function handleNewChat() {
    const btn = queryFirst(SELECTORS.newChatButton);
    if (btn) {
      btn.click();
    } else {
      window.location.href = "https://gemini.google.com/app";
    }
    emitToRust({ type: "history", messages: [] });
    await sleep(220);
    pushStatus();
  }

  async function waitForEnabledSendButton(maxWaitMs) {
    const existing = queryFirst(SELECTORS.sendButton);
    if (!hasVisibleAttachmentSpinner() && isButtonEnabled(existing)) {
      return existing;
    }
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      await sleep(50);
      const spinner = hasVisibleAttachmentSpinner();
      const btn = queryFirst(SELECTORS.sendButton);
      if (!spinner && isButtonEnabled(btn)) return btn;
    }
    const fallbackBtn = queryFirst(SELECTORS.sendButton);
    return isButtonEnabled(fallbackBtn) ? fallbackBtn : null;
  }

  async function waitForSubmissionConfirmed(editor, prevCount, maxWaitMs = 2000) {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      const editorText = (editor.textContent || "").trim();
      const stopBtn = queryFirst(SELECTORS.stopButton);
      const count = document.querySelectorAll(MODEL_RESPONSE_SELECTOR).length;
      if (!editorText || stopBtn || count > prevCount) return true;
      await sleep(60);
    }
    return false;
  }

  async function runSendPromptPipeline(cmd) {
    const requestId = cmd.request_id;

    if (activeStream) {
      emitToRust({
        type: "error",
        request_id: requestId,
        code: "BUSY",
        message: "Gemini уже генерирует ответ.",
        recoverable: true,
      });
      return;
    }

    if (detectNeedsLogin()) {
      const st = computeStatus();
      emitToRust(st);
      emitToRust({
        type: "error",
        request_id: requestId,
        code: "NOT_LOGGED_IN",
        message: "Требуется вход в аккаунт Google. Войдите в открывшемся окне Gemini.",
        recoverable: true,
      });
      return;
    }

    const editor = queryFirst(SELECTORS.editor);
    if (!editor) {
      const st = computeStatus();
      emitToRust(st);
      emitToRust({
        type: "error",
        request_id: requestId,
        code: st.needs_login ? "NOT_LOGGED_IN" : "SELECTOR_NOT_FOUND",
        message: st.needs_login
          ? "Требуется вход в аккаунт Google. Нажмите «Войти в Google»."
          : "Не найдено поле ввода Gemini. Откройте окно Gemini из трея для проверки.",
        recoverable: true,
      });
      return;
    }

    const attachments = cmd.staged_upload_id
      ? consumeStagedUpload(cmd.staged_upload_id)
      : Array.isArray(cmd.attachments)
        ? cmd.attachments
        : [];
    const hasAttachments = attachments.length > 0;
    if (hasAttachments) {
      const attached = await attachFiles(editor, attachments);
      if (!attached) {
        emitToRust({
          type: "error",
          request_id: requestId,
          code: "ATTACHMENT_FAILED",
          message: "Не удалось прикрепить файлы в редактор Gemini.",
          recoverable: true,
        });
        return;
      }
    }

    // Instant whole-text insert
    insertTextInstant(editor, cmd.text || "");
    const prevCount = document.querySelectorAll(MODEL_RESPONSE_SELECTOR).length;

    const sendBtn = await waitForEnabledSendButton(hasAttachments ? 12000 : 1500);
    const triggerSubmit = (btn) => {
      if (btn && isButtonEnabled(btn)) {
        btn.click();
      } else {
        editor.focus();
        editor.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            code: "Enter",
            keyCode: 13,
            which: 13,
            bubbles: true,
            cancelable: true,
          })
        );
      }
    };

    triggerSubmit(sendBtn);
    let submitted = await waitForSubmissionConfirmed(editor, prevCount, 1800);
    if (!submitted) {
      const retryBtn = await waitForEnabledSendButton(2000);
      triggerSubmit(retryBtn);
      submitted = await waitForSubmissionConfirmed(editor, prevCount, 2200);
    }

    if (!submitted) {
      emitToRust({
        type: "error",
        request_id: requestId,
        code: "SUBMIT_FAILED",
        message: "Кнопка отправки Gemini не сработала — проверьте встроенное окно Gemini.",
        recoverable: true,
      });
      return;
    }

    emitToRust({ type: "ack", request_id: requestId, stage: "submitted" });
    startResponseObserver(requestId, prevCount, Number(cmd.timeout_ms) || 120000);
  }

  async function handleSendPrompt(cmd) {
    const requestId = cmd && cmd.request_id ? cmd.request_id : null;
    const hasFiles = Boolean(
      (cmd && cmd.staged_upload_id) ||
        (cmd && Array.isArray(cmd.attachments) && cmd.attachments.length > 0)
    );
    try {
      await withTimeout(
        runSendPromptPipeline(cmd),
        hasFiles ? 55000 : 25000,
        "send_prompt pipeline"
      );
    } catch (err) {
      console.error("[wdskOverlay] send_prompt failed:", err);
      emitToRust({
        type: "error",
        request_id: requestId,
        code: "INTERNAL_ERROR",
        message: `Ошибка отправки в Gemini: ${err && err.message ? err.message : String(err)}`,
        recoverable: true,
      });
    }
  }

  function startResponseObserver(requestId, prevCount, timeoutMs) {
    let seq = 0;
    let lastMarkdown = "";
    let lastThinking = null;
    let lastChangeAt = performance.now();
    let lastEmitAt = 0;
    let throttleTimer = null;
    let stopSeen = false;
    let finished = false;

    const hardTimeout = setTimeout(() => {
      if (!finished) {
        cleanup();
        emitToRust({
          type: "error",
          request_id: requestId,
          code: "STREAM_TIMEOUT",
          message: "Таймаут ожидания ответа от Gemini.",
          recoverable: true,
        });
      }
    }, timeoutMs);

    const cleanup = () => {
      if (finished) return;
      finished = true;
      clearTimeout(hardTimeout);
      if (throttleTimer) clearTimeout(throttleTimer);
      clearInterval(pollInterval);
      observer.disconnect();
      activeStream = null;
      pushStatus();
    };

    const emitChunk = (md, thinking) => {
      seq += 1;
      lastEmitAt = performance.now();
      emitToRust({
        type: "stream_chunk",
        request_id: requestId,
        seq,
        markdown: md,
        thinking_status: md ? null : thinking,
      });
    };

    const finish = (reason) => {
      if (finished) return;
      const responses = document.querySelectorAll(MODEL_RESPONSE_SELECTOR);
      const target = responses.length > prevCount ? responses[responses.length - 1] : null;
      const finalMd = target ? extractAnswerMarkdown(target) : lastMarkdown;
      seq += 1;
      cleanup();
      emitToRust({
        type: "stream_done",
        request_id: requestId,
        seq,
        markdown: finalMd || lastMarkdown,
        reason,
      });
    };

    const inspect = () => {
      if (finished) return;
      const responses = document.querySelectorAll(MODEL_RESPONSE_SELECTOR);
      const hasNewResponse = responses.length > prevCount;
      const stopBtn = queryFirst(SELECTORS.stopButton);
      if (stopBtn) stopSeen = true;
      if (!hasNewResponse) return;

      const latest = responses[responses.length - 1];
      const md = extractAnswerMarkdown(latest);
      const thinking = md ? null : extractThinkingStatus(latest);
      const now = performance.now();

      if (md && md !== lastMarkdown) {
        lastMarkdown = md;
        lastThinking = null;
        lastChangeAt = now;
        const elapsed = now - lastEmitAt;
        if (elapsed >= 70) {
          emitChunk(md, null);
        } else if (!throttleTimer) {
          throttleTimer = setTimeout(() => {
            throttleTimer = null;
            if (!finished && lastMarkdown) emitChunk(lastMarkdown, null);
          }, 70 - elapsed);
        }
      } else if (!md && thinking && thinking !== lastThinking) {
        lastThinking = thinking;
        lastChangeAt = now;
        emitChunk("", thinking);
      }

      const idleMs = now - lastChangeAt;
      const hasActions = Boolean(queryFirst(SELECTORS.responseActions, latest));

      if (lastMarkdown) {
        if (stopSeen && !stopBtn && idleMs >= 400) {
          finish("completed");
        } else if (!stopBtn && hasActions && idleMs >= 650) {
          finish("completed");
        } else if (!stopBtn && idleMs >= 8000 && hasActions) {
          finish("idle_timeout");
        } else if (!stopBtn && idleMs >= 15000) {
          finish("idle_timeout");
        }
      }
    };

    const observer = new MutationObserver(() => inspect());
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["disabled", "aria-label", "aria-disabled", "class"],
    });

    const pollInterval = setInterval(inspect, 220);

    activeStream = {
      requestId,
      stopFn: () => {
        const stopBtn = queryFirst(SELECTORS.stopButton);
        if (stopBtn) stopBtn.click();
        finish("aborted");
      },
    };
    pushStatus();
  }

  window.__wdskHandleCommand = (cmd) => {
    if (!cmd || typeof cmd !== "object") return;
    switch (cmd.type) {
      case "get_chats":
        void extractSidebarChats();
        pushStatus();
        break;
      case "get_history":
        extractHistory();
        break;
      case "get_models":
        void handleGetModels();
        break;
      case "select_model":
        void handleSelectModel(cmd.model_id, cmd.reasoning_level || null);
        break;
      case "select_chat":
        void handleSelectChat(cmd.url, cmd.id);
        break;
      case "new_chat":
        void handleNewChat();
        break;
      case "send_prompt":
        void handleSendPrompt(cmd);
        break;
      case "abort_prompt":
        if (activeStream && (!cmd.request_id || activeStream.requestId === cmd.request_id)) {
          activeStream.stopFn();
        }
        break;
      default:
        break;
    }
  };

  const SYNC_BACKOFF_MS = [0, 1200, 2500, 4500, 7500, 12000];
  let syncInFlight = false;
  let lastStatusKey = "";
  let lastObservedAuth = "hydrating";
  let lastObservedUrl = window.location.href;
  let syncState = {
    chats: { done: false, attempts: 0, nextAt: 0, maxAttempts: 6 },
    history: { done: false, attempts: 0, nextAt: 0, maxAttempts: 6 },
    models: { done: false, attempts: 0, nextAt: 0, maxAttempts: 8 },
  };

  function resetSyncState() {
    syncState = {
      chats: { done: false, attempts: 0, nextAt: 0, maxAttempts: 6 },
      history: { done: false, attempts: 0, nextAt: 0, maxAttempts: 6 },
      models: { done: false, attempts: 0, nextAt: 0, maxAttempts: 8 },
    };
  }

  function scheduleNextRetry(channel) {
    channel.attempts += 1;
    const delay =
      SYNC_BACKOFF_MS[Math.min(channel.attempts, SYNC_BACKOFF_MS.length - 1)];
    channel.nextAt = performance.now() + delay;
    if (channel.attempts >= channel.maxAttempts) {
      channel.done = true;
    }
  }

  async function runSyncTick() {
    if (syncInFlight) return;
    syncInFlight = true;
    let nextDelay = 2500;

    try {
      const authState = detectAuthState();
      const curUrl = window.location.href;

      if (authState !== lastObservedAuth) {
        lastObservedAuth = authState;
        lastStatusKey = "";
        if (authState === "logged_in") {
          resetSyncState();
        }
      }

      if (curUrl !== lastObservedUrl) {
        lastObservedUrl = curUrl;
        syncState.history = { done: false, attempts: 0, nextAt: 0, maxAttempts: 6 };
        if (/\/app\/[^/?#]+/.test(curUrl)) {
          syncState.chats = { done: false, attempts: 0, nextAt: 0, maxAttempts: 3 };
        }
      }

      const st = computeStatus();
      const key = `${st.gemini_ready}|${st.needs_login}|${st.busy}|${st.url}|${st.active_chat_title}|${st.active_model_name}|${st.active_reasoning_level}|${st.is_auto_model}`;
      if (key !== lastStatusKey) {
        const ok = await emitToRust(st);
        if (ok) {
          lastStatusKey = key;
        }
      }

      const now = performance.now();
      if (st.gemini_ready && !st.needs_login && !activeStream) {
        if (!syncState.chats.done && now >= syncState.chats.nextAt) {
          const isLastAttempt = syncState.chats.attempts + 1 >= syncState.chats.maxAttempts;
          const found = await extractSidebarChats({
            allowToggle: syncState.chats.attempts === 0,
            skipEmptyEmit: !isLastAttempt,
          });
          if (found.length > 0) {
            syncState.chats.done = true;
          } else {
            scheduleNextRetry(syncState.chats);
          }
        }

        if (!syncState.history.done && now >= syncState.history.nextAt) {
          const isChatPage = /\/app\/[^/?#]+/.test(window.location.href);
          if (!isChatPage) {
            syncState.history.done = true;
          } else {
            const msgs = extractHistory();
            if (msgs.length > 0) {
              syncState.history.done = true;
            } else {
              scheduleNextRetry(syncState.history);
            }
          }
        }

        if (!syncState.models.done && !uiMenuBusy && now >= syncState.models.nextAt) {
          const ok = await handleGetModels();
          if (ok) {
            syncState.models.done = true;
          } else {
            scheduleNextRetry(syncState.models);
          }
        }
      }

      const needsMoreSync =
        st.gemini_ready &&
        (!syncState.chats.done || !syncState.history.done || !syncState.models.done);
      nextDelay =
        authState === "hydrating"
          ? 600
          : authState === "needs_login"
            ? 1200
            : needsMoreSync
              ? 900
              : 2500;
    } catch (err) {
      console.error("[wdskOverlay] runSyncTick error:", err);
      nextDelay = 1500;
    } finally {
      syncInFlight = false;
      setTimeout(runSyncTick, nextDelay);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => setTimeout(runSyncTick, 400), {
      once: true,
    });
  } else {
    setTimeout(runSyncTick, 400);
  }
})();
