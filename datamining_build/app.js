(function () {
  "use strict";

  function start() {
    const dataNode = document.getElementById("course-data");
    const DATA = JSON.parse(dataNode.textContent);
    const core = window.ReviewCore;
    if (!core) throw new Error("复习状态核心未加载");

    const meta = DATA.meta;
    const chapters = DATA.chapters;
    const chapterMap = Object.fromEntries(chapters.map(function (chapter) { return [chapter.id, chapter]; }));
    const questions = core.allQuestions(chapters);
    const questionMap = Object.fromEntries(questions.map(function (question) { return [question.id, question]; }));
    const questionIndex = new Map();
    chapters.forEach(function (chapter) {
      chapter.questions.forEach(function (question, index) {
        questionIndex.set(question.id, index + 1);
      });
    });

    const CN = ["一", "二", "三", "四", "五", "六"];
    const TYPE_OPTIONS = ["选择题", "判断题", "填空题", "简答题", "计算题"];
    const STORAGE_KEY = meta.storageKey || "data-mining-review-v1";
    const app = document.getElementById("app");
    const sideNav = document.getElementById("side-nav");
    const wrongBubble = document.getElementById("wrong-bubble");
    const toastNode = document.getElementById("toast");
    const completionDialog = document.getElementById("completion-dialog");

    let state = loadState();
    let storageWarningShown = false;
    let toastTimer = null;
    let route = parseRoute();
    let completedBefore = core.overallStats(chapters, state).allComplete;

    const ui = {
      chapterFilter: { type: "all", status: "all", query: "" },
      practiceFilter: { chapter: "all", type: "all", status: "all", query: "" },
      wrongFilter: { chapter: "all", type: "all", query: "" },
      redo: new Set()
    };

    function loadState() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        return core.normalizeState(raw ? JSON.parse(raw) : null);
      } catch (error) {
        return core.createState();
      }
    }

    function saveState() {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (error) {
        if (!storageWarningShown) {
          storageWarningShown = true;
          toast("浏览器未允许本地存储，本次操作在刷新后可能丢失。");
        }
      }
    }

    function esc(value) {
      return String(value == null ? "" : value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }

    function chapterLabel(chapter) {
      return "第" + CN[chapter.number - 1] + "章";
    }

    function currentStats() {
      return core.overallStats(chapters, state);
    }

    function showToast(message) {
      window.clearTimeout(toastTimer);
      toastNode.textContent = message;
      toastNode.hidden = false;
      toastTimer = window.setTimeout(function () { toastNode.hidden = true; }, 2800);
    }

    function parseRoute() {
      const raw = (window.location.hash || "#/").replace(/^#/, "");
      const parts = raw.split("?")[0].split("/").filter(Boolean);
      if (parts.length === 0) return { name: "home" };
      if (parts[0] === "chapter" && chapterMap[parts[1]]) {
        return { name: "chapter", chapterId: parts[1] };
      }
      if (parts[0] === "practice") return { name: "practice" };
      if (parts[0] === "wrong") return { name: "wrong" };
      if (parts[0] === "exam") return { name: "exam" };
      return { name: "notfound" };
    }

    function goTop() {
      const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    }

    function renderSidebar() {
      const overall = currentStats();
      sideNav.innerHTML = chapters.map(function (chapter) {
        const stats = overall.chapters[chapter.id];
        const active = route.name === "chapter" && route.chapterId === chapter.id;
        return `<a class="side-link" href="#/chapter/${esc(chapter.id)}"${active ? ' aria-current="page"' : ""}>
          <span class="side-index">${String(chapter.number).padStart(2, "0")}</span>
          <span>${esc(chapter.title.replace(/^[^·]*·\s*/, ""))}</span>
          <span class="side-mini" aria-hidden="true"><span style="width:${stats.knowledgePercent}%"></span></span>
        </a>`;
      }).join("");
    }

    function updateChrome() {
      const overall = currentStats();
      wrongBubble.textContent = String(overall.wrongCount);
      wrongBubble.dataset.count = String(overall.wrongCount);
      document.querySelectorAll("[data-nav]").forEach(function (link) {
        const active = link.dataset.nav === route.name ||
          (link.dataset.nav === "home" && route.name === "notfound");
        if (active) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
      });
      renderSidebar();
    }

    function meter(label, value, max, options) {
      const opts = options || {};
      const percent = max ? Math.round(value / max * 100) : 0;
      const variant = opts.variant ? " meter--" + opts.variant : "";
      const accessibleLabel = esc(opts.label || label);
      return `<div class="metric">
        <div class="metric-label"><span>${esc(label)}</span><span class="metric-value">${value}/${max}</span></div>
        <div class="meter${variant}" role="progressbar" aria-label="${accessibleLabel}" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${value}"><span style="width:${percent}%"></span></div>
        <div class="meter-text">${percent}%${opts.extra ? " · " + esc(opts.extra) : ""}</div>
      </div>`;
    }

    function stageMessage(overall) {
      if (overall.allComplete) {
        return "<strong>恭喜您已完成全部复习！</strong>知识点已全部掌握，全部练习均已答对。";
      }
      if (overall.knowledgeMastered === overall.knowledgeTotal && overall.correct < overall.questionTotal) {
        return `知识点已全部掌握。练习还有 <strong>${overall.questionTotal - overall.correct}</strong> 题未答对，优先清理错题和计算题步骤。`;
      }
      if (overall.correct === overall.questionTotal && overall.knowledgeMastered < overall.knowledgeTotal) {
        return `全部练习已答对，但还有 <strong>${overall.knowledgeTotal - overall.knowledgeMastered}</strong> 个知识点未勾选掌握。`;
      }
      const percent = overall.knowledgePercent;
      let advice = "先从第一章建立框架，再把第二、三章的公式和计算步骤练熟。";
      if (percent >= 70) advice = "已进入后半程，建议集中处理错题、待核实口径和第三至第五章的大题。";
      else if (percent >= 40) advice = "复习正在推进，继续按章节完成知识卡，并用章节练习检验。";
      else if (percent > 0) advice = "保持节奏：每看完一个知识点和例题，就勾选掌握，再做对应练习。";
      return `当前掌握 <strong>${percent}%</strong>。${advice}`;
    }

    function overallProgressPanel(overall) {
      return `<section class="progress-panel" aria-label="整体复习进度">
        <div class="progress-grid">
          ${meter("全部知识点掌握", overall.knowledgeMastered, overall.knowledgeTotal, { label: "全部知识点掌握比例" })}
          ${meter("全部练习题答对", overall.correct, overall.questionTotal, { variant: "success", label: "全部练习题答对比例", extra: "已答 " + overall.answered + " 题" })}
        </div>
        <p class="stage-note" id="stage-message">${stageMessage(overall)}</p>
      </section>`;
    }

    function chapterProgressPanel(stats) {
      return `<section class="progress-panel" id="chapter-progress" aria-label="本章进度">
        <div class="progress-grid">
          ${meter("本章知识点掌握", stats.knowledgeMastered, stats.knowledgeTotal, { label: "本章知识点掌握比例" })}
          ${meter("本章练习题答对", stats.correct, stats.questionTotal, { variant: "success", label: "本章练习题答对比例", extra: "已答 " + stats.answered + " 题" })}
        </div>
        <p class="meter-text">题目正确率按“答对题数 ÷ 本章总题数”计算；已作答题目中的正确率为 ${stats.answeredAccuracyPercent}%。${stats.wrongCount ? "错题集保留 " + stats.wrongCount + " 题。" : ""}</p>
      </section>`;
    }

    function priorityTag(priority) {
      if (!priority) return "";
      const focus = /必考|必背|高频|录音重点/.test(priority);
      return `<span class="tag${focus ? " tag--focus" : ""}">${esc(priority)}</span>`;
    }

    function renderBlocks(blocks) {
      return blocks.map(function (block) {
        if (block.type === "p") return `<div class="content-block"><p>${esc(block.text)}</p></div>`;
        if (block.type === "ul" || block.type === "ol") {
          const items = block.items.map(function (item) { return `<li>${esc(item)}</li>`; }).join("");
          return `<div class="content-block"><${block.type}>${items}</${block.type}></div>`;
        }
        if (block.type === "formula") {
          return `<div class="formula-box">${esc(block.text)}${block.caption ? `<span class="formula-caption">${esc(block.caption)}</span>` : ""}</div>`;
        }
        if (block.type === "note") return `<div class="note-box">${esc(block.text)}</div>`;
        if (block.type === "table") {
          const headers = block.headers.map(function (header) { return `<th scope="col">${esc(header)}</th>`; }).join("");
          const rows = block.rows.map(function (row) {
            return "<tr>" + row.map(function (cell) { return `<td>${esc(cell)}</td>`; }).join("") + "</tr>";
          }).join("");
          return `<div class="table-wrap"><table><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table></div>`;
        }
        return "";
      }).join("");
    }

    function renderSteps(steps) {
      if (!Array.isArray(steps) || steps.length === 0) return "";
      return `<ol class="steps">${steps.map(function (step) { return `<li>${esc(step)}</li>`; }).join("")}</ol>`;
    }

    function renderExample(example) {
      if (!example) return "";
      const caution = example.caution || example.note;
      return `<aside class="example" aria-label="知识点配套例题">
        <p class="example-title">配套例题 · 先自己动手，再核对步骤</p>
        <p class="example-question">${esc(example.question)}</p>
        <details>
          <summary>查看参考答案与推导</summary>
          ${renderSteps(example.steps)}
          ${example.answer ? `<div class="answer-box"><strong>参考答案：</strong>${esc(example.answer)}</div>` : ""}
          ${caution ? `<div class="caution-box"><strong>待核实 / 注意：</strong>${esc(caution)}</div>` : ""}
        </details>
      </aside>`;
    }

    function renderKnowledge(chapter) {
      return chapter.knowledge.map(function (item, index) {
        const checked = state.mastery[item.id] === true;
        return `<article class="knowledge-card${checked ? " is-mastered" : ""}" id="${esc(item.id)}">
          <div class="knowledge-index" aria-hidden="true">${String(index + 1).padStart(2, "0")}</div>
          <div class="knowledge-body">
            <div class="knowledge-head"><h3>${esc(item.title)}</h3>${priorityTag(item.priority)}</div>
            ${renderBlocks(item.blocks)}
            ${renderExample(item.example)}
            <label class="mastery-toggle">
              <input type="checkbox" data-mastery="${esc(item.id)}"${checked ? " checked" : ""}>
              <span>我已掌握这个知识点与例题</span>
            </label>
          </div>
        </article>`;
      }).join("");
    }

    function renderHome() {
      const overall = currentStats();
      const continueChapter = chapters.find(function (chapter) {
        return !overall.chapters[chapter.id].complete;
      }) || chapters[0];
      const wrong = overall.wrongCount;

      const cards = chapters.map(function (chapter) {
        const stats = overall.chapters[chapter.id];
        return `<a class="chapter-card" href="#/chapter/${esc(chapter.id)}">
          <div class="chapter-top">
            <span class="chapter-number">CHAPTER ${String(chapter.number).padStart(2, "0")}</span>
            ${stats.complete ? '<span class="tag tag--done">已完成</span>' : priorityTag(chapter.focus)}
          </div>
          <h3>${esc(chapter.title)}</h3>
          <p>${esc(chapter.description)}</p>
          <div class="chapter-card-stats">
            <div class="chapter-stat-line"><span>知识点掌握</span><strong>${stats.knowledgeMastered}/${stats.knowledgeTotal} · ${stats.knowledgePercent}%</strong></div>
            <div class="meter" role="progressbar" aria-label="${chapterLabel(chapter)}知识点掌握" aria-valuemin="0" aria-valuemax="${stats.knowledgeTotal}" aria-valuenow="${stats.knowledgeMastered}"><span style="width:${stats.knowledgePercent}%"></span></div>
            <div class="chapter-stat-line" style="margin-top:10px"><span>练习答对</span><strong>${stats.correct}/${stats.questionTotal}</strong></div>
            ${stats.wrongCount ? `<div class="chapter-wrong">错题集保留 ${stats.wrongCount} 题 · 可继续重做</div>` : ""}
          </div>
        </a>`;
      }).join("");

      const calculations = meta.exam.mustCalculate.map(function (item) {
        const chapter = chapterMap["c" + item.chapter];
        return `<li><strong>${chapterLabel(chapter)}：</strong>${esc(item.text)}</li>`;
      }).join("");

      app.innerHTML = `<div class="page home-page">
        <header class="page-head">
          <p class="eyebrow">DATA MINING · 期末复习工作簿</p>
          <h2 class="page-title">数据挖掘</h2>
          <p class="page-lede">按“知识卡与例题 → 章节练习 → 错题重做”的顺序复习。所有勾选、答题和错题记录只保存在当前浏览器。</p>
          <div class="meta-row"><span class="tag tag--chapter">六章 · ${overall.knowledgeTotal} 个知识专题</span><span class="tag">${overall.questionTotal} 道练习</span><span class="tag tag--focus">第三、四、五章为必考大题重点</span></div>
        </header>
        ${overallProgressPanel(overall)}
        <section class="wrong-banner" aria-label="错题入口">
          <div><h2>${wrong ? `错题集里有 ${wrong} 道题` : "错题集目前为空"}</h2><p>答错会自动收录；重新答对后可选择移出错题集，原题的错题标记会保留到你手动移出。</p></div>
          <a class="btn${wrong ? "" : " btn--secondary"}" href="#/wrong">${wrong ? "去重做错题" : "查看错题集"}</a>
        </section>
        <div class="section-head"><div><h2>六章复习导航</h2><p>每章先学知识点和例题，再完成章节练习。</p></div><a class="text-link" href="#/chapter/${esc(continueChapter.id)}">${overall.knowledgeMastered ? "继续未完成章节" : "从第一章开始"} →</a></div>
        <div class="chapter-grid">${cards}</div>
        <div class="section-head"><div><h2>考前优先级</h2><p>以录音划重点为准，不把自建练习当作考试真题。</p></div><a class="text-link" href="#/exam">全部公式与应试提示 →</a></div>
        <div class="focus-grid">
          <section class="focus-panel"><h2>计算题主线</h2><ul>${calculations}</ul></section>
          <aside class="exam-mini"><h2>大题书写提醒</h2><p>不要只写最终数值。至少写出已知条件、所用公式、代入过程和结果；决策树、K-Means、Apriori 还要保留分配或剪枝过程。</p><a class="text-link" href="#/exam">查看必背公式与“只需看懂”清单 →</a></aside>
        </div>
      </div>`;
    }

    function chapterQuestionData(chapter) {
      return chapter.questions.map(function (question) {
        return Object.assign({}, question, {
          chapterId: chapter.id,
          chapterNumber: chapter.number,
          chapterTitle: chapter.title,
          chapterLabel: chapterLabel(chapter)
        });
      });
    }

    function renderChapter() {
      const chapter = chapterMap[route.chapterId];
      const stats = currentStats().chapters[chapter.id];
      ui.chapterFilter = { type: "all", status: "all", query: "" };
      app.innerHTML = `<div class="page chapter-page">
        <nav class="breadcrumb" aria-label="面包屑"><a href="#/">数据挖掘</a> / <span>${chapterLabel(chapter)}</span></nav>
        <header class="page-head">
          <p class="eyebrow">${chapterLabel(chapter)} · CHAPTER ${String(chapter.number).padStart(2, "0")}</p>
          <h2 class="page-title">${esc(chapter.title)}</h2>
          <p class="page-lede">${esc(chapter.description)}</p>
          <div class="meta-row"><span class="tag tag--chapter">${chapterLabel(chapter)}</span>${priorityTag(chapter.focus)}<span class="tag">${chapter.knowledge.length} 个知识专题</span><span class="tag">${chapter.questions.length} 道练习</span></div>
        </header>
        ${chapterProgressPanel(stats)}
        <div class="chapter-toolbar no-print"><button class="tool-btn" type="button" data-scroll="knowledge-section">↓ 知识点与例题</button><button class="tool-btn" type="button" data-scroll="practice-section">↓ 章节练习</button><button class="tool-btn" type="button" data-action="print">打印当前章</button></div>
        <section id="knowledge-section" aria-labelledby="knowledge-heading">
          <div class="section-head"><div><h2 id="knowledge-heading">知识点与配套例题</h2><p>展开例题核对推导，再勾选“我已掌握”。</p></div></div>
          <div class="knowledge-list">${renderKnowledge(chapter)}</div>
        </section>
        <section class="practice-section" id="practice-section" aria-labelledby="practice-heading">
          <div class="section-head"><div><h2 id="practice-heading">章节小练习</h2><p>客观题自动判分；简答与计算题对照步骤后自评。</p></div></div>
          <div id="filter-area">${renderFilterBar("chapter", chapter.questions.length)}</div>
          <p class="filter-result" id="filter-result" aria-live="polite"></p>
          <div class="question-list" id="question-list"></div>
        </section>
        <nav class="pager" aria-label="章节翻页">
          ${chapter.number > 1 ? `<a href="#/chapter/c${chapter.number - 1}"><span>上一章</span><strong>第${CN[chapter.number - 2]}章 · ${esc(chapterMap["c" + (chapter.number - 1)].title)}</strong></a>` : '<span></span>'}
          ${chapter.number < 6 ? `<a href="#/chapter/c${chapter.number + 1}"><span>下一章</span><strong>第${CN[chapter.number]}章 · ${esc(chapterMap["c" + (chapter.number + 1)].title)}</strong></a>` : `<a href="#/exam"><span>复习完成后</span><strong>查看公式与应试提示 →</strong></a>`}
        </nav>
      </div>`;
      refreshQuestionArea();
    }

    function typeOptions(selected) {
      return TYPE_OPTIONS.map(function (type) {
        return `<option value="${esc(type)}"${selected === type ? " selected" : ""}>${esc(type)}</option>`;
      }).join("");
    }

    function chapterOptions(selected) {
      return chapters.map(function (chapter) {
        return `<option value="${esc(chapter.id)}"${selected === chapter.id ? " selected" : ""}>${chapterLabel(chapter)} · ${esc(chapter.title)}</option>`;
      }).join("");
    }

    function renderFilterBar(scope, total) {
      let filters;
      if (scope === "chapter") filters = ui.chapterFilter;
      else if (scope === "wrong") filters = ui.wrongFilter;
      else filters = ui.practiceFilter;

      const idPrefix = "filter-" + scope;
      const chapterField = scope !== "chapter" ? `<div class="field"><label for="${idPrefix}-chapter">章节</label><select id="${idPrefix}-chapter" data-filter="chapter"><option value="all"${filters.chapter === "all" ? " selected" : ""}>全部章节</option>${chapterOptions(filters.chapter)}</select></div>` : "";
      const statusField = scope !== "wrong" ? `<div class="field"><label for="${idPrefix}-status">答题状态</label><select id="${idPrefix}-status" data-filter="status"><option value="all"${filters.status === "all" ? " selected" : ""}>全部状态</option>${[["unanswered", "未做"], ["correct", "已答对"], ["wrong", "答错"]].map(function (item) { return `<option value="${item[0]}"${filters.status === item[0] ? " selected" : ""}>${item[1]}</option>`; }).join("")}</select></div>` : "";

      return `<div class="filter-bar" role="search" aria-label="题目筛选">
        ${chapterField}
        <div class="field"><label for="${idPrefix}-type">题型</label><select id="${idPrefix}-type" data-filter="type"><option value="all"${filters.type === "all" ? " selected" : ""}>全部题型</option>${typeOptions(filters.type)}</select></div>
        ${statusField}
        <div class="field search-field"><label for="${idPrefix}-query">题干关键词</label><input id="${idPrefix}-query" type="search" data-filter="query" value="${esc(filters.query)}" placeholder="例如：信息增益、K-Means、支持度"></div>
      </div>`;
    }

    function questionContext() {
      if (route.name === "chapter") {
        const chapter = chapterMap[route.chapterId];
        return {
          scope: "chapter",
          all: chapterQuestionData(chapter),
          filters: ui.chapterFilter,
          emptyTitle: "本章没有符合筛选条件的题目",
          emptyText: "可以更换题型、答题状态或题干关键词。"
        };
      }
      if (route.name === "wrong") {
        return {
          scope: "wrong",
          all: questions,
          filters: ui.wrongFilter,
          wrongOnly: true,
          emptyTitle: "错题集还是空的",
          emptyText: "练习答错后会自动收录到这里。已经移出的题不会继续显示，但答题记录仍保留。"
        };
      }
      return {
        scope: "practice",
        all: questions,
        filters: ui.practiceFilter,
        emptyTitle: "没有符合条件的题目",
        emptyText: "尝试调整章节、题型、答题状态，或更换题干关键词。"
      };
    }

    function refreshQuestionArea() {
      const listNode = document.getElementById("question-list");
      const resultNode = document.getElementById("filter-result");
      if (!listNode || !resultNode) return;
      const context = questionContext();
      const filtered = core.filterQuestions(context.all, {
        chapter: context.scope === "chapter" ? route.chapterId : context.filters.chapter,
        type: context.filters.type,
        status: context.filters.status,
        query: context.filters.query,
        state: state,
        wrongOnly: context.wrongOnly === true
      });

      const baseCount = context.wrongOnly
        ? context.all.filter(function (question) { return state.wrong[question.id]; }).length
        : context.all.length;
      resultNode.textContent = `显示 ${filtered.length} 题 / ${context.wrongOnly ? "错题集共 " + baseCount + " 题" : "本题库范围共 " + baseCount + " 题"}`;

      if (filtered.length === 0) {
        const noWrongAtAll = context.wrongOnly && baseCount === 0;
        listNode.innerHTML = `<div class="empty-state">
          <h3>${noWrongAtAll ? context.emptyTitle : "没有符合筛选条件的题目"}</h3>
          <p>${noWrongAtAll ? context.emptyText : context.emptyText}</p>
          ${noWrongAtAll ? '<a class="btn" href="#/practice">去题库做练习</a>' : '<button class="btn btn--secondary" type="button" data-action="clear-filters">清除筛选条件</button>'}
        </div>`;
        return;
      }
      listNode.innerHTML = filtered.map(function (question) { return renderQuestion(question, context.scope); }).join("");
    }

    function correctAnswerText(question) {
      if (question.type === "选择题" || question.type === "判断题") {
        const index = Number(question.answerIndex);
        return String.fromCharCode(65 + index) + ". " + question.options[index];
      }
      if (question.type === "填空题") {
        return (question.acceptedAnswers || []).join(" / ");
      }
      return question.reference || "见参考答案";
    }

    function renderQuestion(question, scope) {
      const answer = state.answers[question.id];
      const status = core.answerStatus(state, question.id);
      const isWrong = Boolean(state.wrong[question.id]);
      const isRedo = ui.redo.has(question.id);
      const showResult = status !== "unanswered" && !isRedo;
      const isObjective = ["选择题", "判断题", "填空题"].includes(question.type);
      const number = questionIndex.get(question.id);
      const selected = answer ? answer.selected : null;
      const cardClass = "question-card" + (isWrong ? " is-wrong" : status === "correct" ? " is-correct" : "");
      const masteredQuestion = state.questionMastery[question.id] === true;

      let answerArea = "";
      if (question.type === "选择题" || question.type === "判断题") {
        const options = question.options.map(function (option, index) {
          const checked = showResult ? Number(selected) === index : false;
          return `<label class="option"><input type="radio" name="answer" value="${index}"${checked ? " checked" : ""}${showResult ? " disabled" : ""}><span>${String.fromCharCode(65 + index)}. ${esc(option)}</span></label>`;
        }).join("");
        answerArea = `<form class="answer-form" data-question="${esc(question.id)}">
          <fieldset class="options"><legend>${esc(question.type)}选项</legend>${options}</fieldset>
          ${showResult ? "" : '<button class="btn" type="submit">提交答案</button>'}
        </form>`;
      } else if (question.type === "填空题") {
        answerArea = showResult
          ? `<p><strong>你的答案：</strong>${esc(selected || "未填写")}</p>`
          : `<form class="answer-form" data-question="${esc(question.id)}"><div class="fill-wrap"><label for="fill-${esc(question.id)}" class="tag">填写答案</label><input class="fill-input" id="fill-${esc(question.id)}" name="fill" type="text" autocomplete="off" placeholder="输入后提交" value=""><button class="btn" type="submit">提交答案</button></div></form>`;
      } else if (!showResult) {
        answerArea = `<details class="answer-details"><summary>查看参考答案与分步解析</summary>${renderReference(question)}
          <div class="subjective-actions"><p>请对照步骤诚实自评；自评“答错”会自动进入错题集。</p><div class="btn-row"><button class="btn btn--small" type="button" data-self-grade="correct" data-question="${esc(question.id)}">我答对了</button><button class="btn btn--small btn--secondary" type="button" data-self-grade="wrong" data-question="${esc(question.id)}">我答错了</button></div></div>
        </details>`;
      }

      let feedback = "";
      if (showResult) {
        const correct = status === "correct";
        if (isObjective) {
          feedback = `<div class="feedback ${correct ? "feedback--correct" : "feedback--wrong"}" data-feedback-for="${esc(question.id)}" tabindex="-1">
            <h4>${correct ? "✓ 回答正确" : "× 回答错误"}</h4>
            ${!correct ? `<p><strong>正确答案：</strong>${esc(correctAnswerText(question))}</p>` : ""}
            <p>${esc(question.explanation || "")}</p>
            ${isWrong && !correct ? "<p>已自动收录到错题集。可查看解析后点击“再做一次”。</p>" : ""}
            ${isWrong && correct ? "<p>本题已订正，但仍保留在错题集中；可手动移出。</p>" : ""}
          </div>`;
        } else {
          feedback = `<div class="feedback ${correct ? "feedback--correct" : "feedback--wrong"}" data-feedback-for="${esc(question.id)}" tabindex="-1">
            <h4>${correct ? "✓ 已自评答对" : "× 已自评答错"}</h4>
            <p>${!correct ? "本题已自动收录到错题集。请按步骤重新推导，再点击“再做一次”。" : "已记录为答对。计算或简答题以你刚才的诚实自评为依据。"}</p>
          </div>
          <div class="reference-box"><h4>参考答案与分步解析</h4>${renderSteps(question.steps)}<p><strong>参考答案：</strong>${esc(question.reference)}</p>${question.explanation ? `<p>${esc(question.explanation)}</p>` : ""}</div>`;
        }
      }

      const wrongActions = isWrong && status === "correct" ? `<div class="btn-row">
        <button class="btn btn--small btn--secondary" type="button" data-remove-wrong="${esc(question.id)}" data-mark-mastered="false">移出错题集</button>
        <button class="btn btn--small" type="button" data-remove-wrong="${esc(question.id)}" data-mark-mastered="true">标记本题已掌握并移出</button>
      </div>` : "";

      const redoAction = showResult ? `<button class="btn btn--ghost btn--small" type="button" data-redo="${esc(question.id)}">再做一次</button>` : "";
      const masteredNote = masteredQuestion ? '<span class="question-mastered-note">✓ 已标记本题掌握</span>' : "";

      return `<article class="${cardClass}" data-question-card="${esc(question.id)}">
        <div class="question-head">
          <span class="q-number">${question.chapterNumber}-${number}</span>
          <span class="tag tag--chapter">${esc(question.chapterLabel)}</span>
          <span class="tag">${esc(question.type)}</span>
          <span class="tag">${esc(question.topic)}</span>
          ${priorityTag(question.priority)}
          ${isWrong ? '<span class="tag tag--wrong">错题</span>' : ""}
          ${isWrong && status === "correct" ? '<span class="tag tag--done">已订正</span>' : ""}
        </div>
        <p class="q-stem">${esc(question.stem)}</p>
        ${answerArea}
        ${feedback}
        <div class="btn-row">${redoAction}${masteredNote}</div>
        ${wrongActions}
      </article>`;
    }

    function renderReference(question) {
      return `${renderSteps(question.steps)}<div class="answer-box"><strong>参考答案：</strong>${esc(question.reference)}</div>${question.explanation ? `<p>${esc(question.explanation)}</p>` : ""}`;
    }

    function renderPractice() {
      const total = questions.length;
      app.innerHTML = `<div class="page practice-page">
        <header class="page-head">
          <p class="eyebrow">QUESTION BANK · 全题库检索</p>
          <h2 class="page-title">练习题库</h2>
          <p class="page-lede">章节、题型和答题状态可以组合筛选，也可以直接搜索题干关键词。每道题都保留所属章节与题型标签。</p>
          <div class="meta-row"><span class="tag tag--chapter">${total} 道题</span><span class="tag">客观题自动判分</span><span class="tag">简答 / 计算题分步自评</span></div>
        </header>
        <div id="filter-area">${renderFilterBar("practice", total)}</div>
        <p class="filter-result" id="filter-result" aria-live="polite"></p>
        <div class="question-list" id="question-list"></div>
      </div>`;
      refreshQuestionArea();
    }

    function renderWrong() {
      const count = currentStats().wrongCount;
      app.innerHTML = `<div class="page wrong-page">
        <header class="page-head">
          <p class="eyebrow">WRONG QUESTIONS · 错题重做</p>
          <h2 class="page-title">错题集</h2>
          <p class="page-lede">答错自动收录，答对后仍会保留“已订正”和错题标记，直到你手动移出。可按章节、题型筛选并重新作答。</p>
          <div class="meta-row"><span class="tag tag--wrong">${count} 道保留错题</span><span class="tag">重做不影响历史尝试次数</span></div>
        </header>
        <div id="filter-area">${renderFilterBar("wrong", count)}</div>
        <p class="filter-result" id="filter-result" aria-live="polite"></p>
        <div class="question-list" id="question-list"></div>
      </div>`;
      refreshQuestionArea();
    }

    function renderExam() {
      const overview = meta.exam.overview.map(function (item) { return `<li>${esc(item)}</li>`; }).join("");
      const calculate = meta.exam.mustCalculate.map(function (item) {
        return `<li><strong>第${CN[item.chapter - 1]}章：</strong>${esc(item.text)}</li>`;
      }).join("");
      const understand = meta.exam.understandOnly.map(function (item) { return `<li>${esc(item)}</li>`; }).join("");
      const sourceNotes = meta.exam.sourceNotes.map(function (item) { return `<li>${esc(item)}</li>`; }).join("");
      const formulas = chapters.map(function (chapter) {
        const items = meta.exam.formulas.filter(function (formula) { return formula.chapter === chapter.number; });
        if (!items.length) return "";
        return `<section class="formula-group"><h3>${chapterLabel(chapter)} · ${esc(chapter.title)}</h3><div class="formula-list">${items.map(function (item) {
          return `<div class="formula-item"><strong>${esc(item.name)}</strong><code>${esc(item.formula)}</code></div>`;
        }).join("")}</div></section>`;
      }).join("");

      app.innerHTML = `<div class="page exam-page">
        <header class="page-head">
          <p class="eyebrow">EXAM BRIEF · 应试提示与公式</p>
          <h2 class="page-title">应试提示与必背公式</h2>
          <p class="page-lede">先掌握第三、四、五章的大题流程，再用第二章和第六章的公式题巩固。标记“待核实”的内容不要当成教师已确认的唯一答案。</p>
          <div class="meta-row"><button class="btn btn--secondary btn--small" type="button" data-action="print">打印本页</button></div>
        </header>
        <div class="exam-grid">
          <section class="info-panel"><h2>考试与答题提醒</h2><ul>${overview}</ul></section>
          <section class="info-panel"><h2>必考计算范围</h2><ul>${calculate}</ul></section>
          <section class="info-panel"><h2>只需看懂 / 降低准备优先级</h2><ul>${understand}</ul></section>
          <section class="info-panel"><h2>计算过程自查</h2><ol><li>先写已知量、样本数和阈值。</li><li>写出公式及每个符号的含义。</li><li>保留代入、分支、计数或质心求和。</li><li>最后写结果，并按题目要求判断类别、簇或规则强弱。</li><li>遇到PPT数值不一致，保留正确核算与“待核实”，不要擅自编造教师口径。</li></ol></section>
          <section class="info-panel info-panel--wide"><h2>核心公式速查</h2><div class="formula-groups">${formulas}</div></section>
          <section class="info-panel info-panel--wide"><h2>素材范围与数值疑义说明</h2><ul class="source-note">${sourceNotes}</ul></section>
        </div>
      </div>`;
    }

    function renderNotFound() {
      app.innerHTML = `<div class="empty-state"><h2>没有找到这个页面</h2><p>请返回六章首页继续复习。</p><a class="btn" href="#/">返回首页</a></div>`;
    }

    function renderRoute() {
      route = parseRoute();
      if (route.name === "home") renderHome();
      else if (route.name === "chapter") renderChapter();
      else if (route.name === "practice") renderPractice();
      else if (route.name === "wrong") renderWrong();
      else if (route.name === "exam") renderExam();
      else renderNotFound();
      updateChrome();
    }

    function afterProgressMutation() {
      saveState();
      updateChrome();
      const overall = currentStats();
      if (overall.allComplete && !completedBefore) showCompletion();
      completedBefore = overall.allComplete;
    }

    function showCompletion() {
      if (completionDialog && typeof completionDialog.showModal === "function") {
        if (!completionDialog.open) completionDialog.showModal();
      } else {
        showToast("恭喜您已完成全部复习！");
      }
    }

    function clearCurrentFilters() {
      let filters;
      if (route.name === "chapter") filters = ui.chapterFilter;
      else if (route.name === "wrong") filters = ui.wrongFilter;
      else filters = ui.practiceFilter;
      Object.keys(filters).forEach(function (key) {
        if (key === "query") filters[key] = "";
        else filters[key] = "all";
      });
      renderRoute();
    }

    document.addEventListener("change", function (event) {
      const target = event.target;
      if (target.matches("[data-mastery]")) {
        const id = target.dataset.mastery;
        core.setMastery(state, id, target.checked);
        const card = target.closest(".knowledge-card");
        if (card) card.classList.toggle("is-mastered", target.checked);
        const chapter = chapterMap[route.chapterId];
        if (chapter && route.name === "chapter") {
          const panel = document.getElementById("chapter-progress");
          if (panel) panel.outerHTML = chapterProgressPanel(currentStats().chapters[chapter.id]);
        }
        afterProgressMutation();
        return;
      }

      if (target.matches("[data-filter]")) {
        const key = target.dataset.filter;
        let filters;
        if (route.name === "chapter") filters = ui.chapterFilter;
        else if (route.name === "wrong") filters = ui.wrongFilter;
        else filters = ui.practiceFilter;
        filters[key] = target.value;
        refreshQuestionArea();
      }
    });

    document.addEventListener("input", function (event) {
      const target = event.target;
      if (target.matches('[data-filter="query"]')) {
        let filters;
        if (route.name === "chapter") filters = ui.chapterFilter;
        else if (route.name === "wrong") filters = ui.wrongFilter;
        else filters = ui.practiceFilter;
        filters.query = target.value;
        refreshQuestionArea();
      }
    });

    document.addEventListener("submit", function (event) {
      const form = event.target;
      if (!form.matches(".answer-form")) return;
      event.preventDefault();
      const qid = form.dataset.question;
      const question = questionMap[qid];
      if (!question) return;
      let response;
      if (question.type === "填空题") {
        response = form.querySelector('input[name="fill"]').value.trim();
        if (!response) { showToast("请先填写答案。"); return; }
      } else {
        const selectedOption = Array.from(form.querySelectorAll('input[name="answer"]')).find(function (input) { return input.checked; });
        if (!selectedOption) { showToast("请先选择一个答案。"); return; }
        response = Number(selectedOption.value);
      }
      const correct = core.gradeObjective(question, response);
      core.recordAnswer(state, qid, correct, response);
      ui.redo.delete(qid);
      refreshQuestionArea();
      afterProgressMutation();
      const feedback = document.querySelector(`[data-feedback-for="${qid}"]`);
      if (feedback) feedback.focus({ preventScroll: true });
    });

    document.addEventListener("click", function (event) {
      const target = event.target.closest("button, a");
      if (!target) return;

      if (target.matches("[data-self-grade]")) {
        const qid = target.dataset.question;
        const correct = target.dataset.selfGrade === "correct";
        core.recordAnswer(state, qid, correct, null);
        ui.redo.delete(qid);
        refreshQuestionArea();
        afterProgressMutation();
        const feedback = document.querySelector(`[data-feedback-for="${qid}"]`);
        if (feedback) feedback.focus({ preventScroll: true });
        return;
      }

      if (target.matches("[data-redo]")) {
        ui.redo.add(target.dataset.redo);
        refreshQuestionArea();
        const card = document.querySelector(`[data-question-card="${target.dataset.redo}"]`);
        if (card) {
          const input = card.querySelector("input, button");
          if (input) input.focus({ preventScroll: true });
        }
        return;
      }

      if (target.matches("[data-remove-wrong]")) {
        const qid = target.dataset.removeWrong;
        core.removeWrong(state, qid);
        if (target.dataset.markMastered === "true") core.setQuestionMastery(state, qid, true);
        saveState();
        refreshQuestionArea();
        updateChrome();
        showToast("已移出错题集，答题记录仍保留。");
        return;
      }

      if (target.matches('[data-action="print"]')) {
        window.print();
        return;
      }

      if (target.matches('[data-action="clear-filters"]')) {
        clearCurrentFilters();
        return;
      }

      if (target.matches("[data-scroll]")) {
        const node = document.getElementById(target.dataset.scroll);
        if (node) node.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }

      if (target.id === "completion-close") {
        completionDialog.close();
        return;
      }

      if (target.matches('a[href^="#"]') && target.getAttribute("href") === "#main-content") {
        event.preventDefault();
        const main = document.getElementById("main-content");
        main.focus();
        main.scrollIntoView({ block: "start" });
      }
    });

    window.addEventListener("hashchange", function () {
      renderRoute();
      goTop();
    });

    renderRoute();
  }

  try {
    start();
  } catch (error) {
    console.error("数据挖掘复习网站初始化失败：", error);
    const app = document.getElementById("app");
    if (app) {
      app.innerHTML = '<div class="empty-state"><h2>页面交互暂时无法启动</h2><p>请使用最新版浏览器重新打开文件。浏览器禁用脚本时，可查看页面底部的完整课程内容；本地进度功能需要启用 JavaScript。</p></div>';
    }
  }
})();
