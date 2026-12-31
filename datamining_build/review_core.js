(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.ReviewCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const ANSWER_STATUSES = new Set(["unanswered", "correct", "wrong"]);

  function createState() {
    return {
      version: 1,
      mastery: {},
      answers: {},
      wrong: {},
      questionMastery: {}
    };
  }

  function isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function normalizeState(raw) {
    const clean = createState();
    if (!isObject(raw)) return clean;

    if (isObject(raw.mastery)) {
      for (const [id, value] of Object.entries(raw.mastery)) {
        if (value === true) clean.mastery[id] = true;
      }
    }

    if (isObject(raw.answers)) {
      for (const [id, value] of Object.entries(raw.answers)) {
        if (!isObject(value) || !ANSWER_STATUSES.has(value.status)) continue;
        const status = value.status === "unanswered" ? "unanswered" : value.status;
        clean.answers[id] = {
          status,
          selected: typeof value.selected === "number" || typeof value.selected === "string"
            ? value.selected
            : null,
          attempts: Number.isFinite(value.attempts) && value.attempts > 0
            ? Math.floor(value.attempts)
            : (status === "unanswered" ? 0 : 1),
          updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : 0
        };
      }
    }

    if (isObject(raw.wrong)) {
      for (const [id, value] of Object.entries(raw.wrong)) {
        const addedAt = isObject(value) && Number.isFinite(value.addedAt)
          ? value.addedAt
          : 0;
        clean.wrong[id] = { addedAt };
      }
    }

    if (isObject(raw.questionMastery)) {
      for (const [id, value] of Object.entries(raw.questionMastery)) {
        if (value === true) clean.questionMastery[id] = true;
      }
    }

    return clean;
  }

  function allQuestions(chapters) {
    return chapters.flatMap(function (chapter) {
      return chapter.questions.map(function (question) {
        return Object.assign({}, question, {
          chapterId: chapter.id,
          chapterNumber: chapter.number,
          chapterTitle: chapter.title,
          chapterLabel: "第" + ["一", "二", "三", "四", "五", "六"][chapter.number - 1] + "章"
        });
      });
    });
  }

  function answerStatus(state, questionId) {
    const answer = state.answers[questionId];
    return answer && ANSWER_STATUSES.has(answer.status) ? answer.status : "unanswered";
  }

  function chapterStats(chapter, state) {
    const knowledgeTotal = chapter.knowledge.length;
    const knowledgeMastered = chapter.knowledge.filter(function (item) {
      return state.mastery[item.id] === true;
    }).length;
    const questionTotal = chapter.questions.length;
    let correct = 0;
    let wrong = 0;
    let answered = 0;
    let wrongCount = 0;

    for (const question of chapter.questions) {
      const status = answerStatus(state, question.id);
      if (status === "correct") correct += 1;
      if (status === "wrong") wrong += 1;
      if (status !== "unanswered") answered += 1;
      if (state.wrong[question.id]) wrongCount += 1;
    }

    return {
      knowledgeTotal,
      knowledgeMastered,
      knowledgePercent: knowledgeTotal ? Math.round(knowledgeMastered / knowledgeTotal * 100) : 0,
      questionTotal,
      correct,
      wrong,
      answered,
      wrongCount,
      accuracy: questionTotal ? correct / questionTotal : 0,
      accuracyPercent: questionTotal ? Math.round(correct / questionTotal * 100) : 0,
      answeredAccuracy: answered ? correct / answered : 0,
      answeredAccuracyPercent: answered ? Math.round(correct / answered * 100) : 0,
      complete: knowledgeMastered === knowledgeTotal && correct === questionTotal
    };
  }

  function overallStats(chapters, state) {
    let knowledgeTotal = 0;
    let knowledgeMastered = 0;
    let questionTotal = 0;
    let correct = 0;
    let answered = 0;
    let wrongCount = 0;
    const chaptersStats = {};

    for (const chapter of chapters) {
      const stats = chapterStats(chapter, state);
      chaptersStats[chapter.id] = stats;
      knowledgeTotal += stats.knowledgeTotal;
      knowledgeMastered += stats.knowledgeMastered;
      questionTotal += stats.questionTotal;
      correct += stats.correct;
      answered += stats.answered;
      wrongCount += stats.wrongCount;
    }

    return {
      knowledgeTotal,
      knowledgeMastered,
      knowledgePercent: knowledgeTotal ? Math.round(knowledgeMastered / knowledgeTotal * 100) : 0,
      questionTotal,
      correct,
      answered,
      wrongCount,
      accuracy: questionTotal ? correct / questionTotal : 0,
      accuracyPercent: questionTotal ? Math.round(correct / questionTotal * 100) : 0,
      answeredAccuracy: answered ? correct / answered : 0,
      answeredAccuracyPercent: answered ? Math.round(correct / answered * 100) : 0,
      allComplete: knowledgeTotal > 0 &&
        knowledgeMastered === knowledgeTotal &&
        questionTotal > 0 &&
        correct === questionTotal,
      chapters: chaptersStats
    };
  }

  function normalizeSearch(value) {
    return String(value == null ? "" : value)
      .normalize("NFKC")
      .toLocaleLowerCase("zh-CN")
      .replace(/[\s\-_–—]+/g, "");
  }

  function normalizeFillAnswer(value) {
    return normalizeSearch(value).replace(/[。．.，,；;：:！!？?、（）()【】\[\]“”"'‘’]/g, "");
  }

  function gradeObjective(question, response) {
    if (question.type === "选择题" || question.type === "判断题") {
      return Number(response) === Number(question.answerIndex);
    }
    if (question.type === "填空题") {
      const actual = normalizeFillAnswer(response);
      return Array.isArray(question.acceptedAnswers) && question.acceptedAnswers.some(function (accepted) {
        return normalizeFillAnswer(accepted) === actual;
      });
    }
    return null;
  }

  function recordAnswer(state, questionId, correct, selected, now) {
    const previous = state.answers[questionId];
    const timestamp = Number.isFinite(now) ? now : Date.now();
    state.answers[questionId] = {
      status: correct ? "correct" : "wrong",
      selected: typeof selected === "number" || typeof selected === "string" ? selected : null,
      attempts: (previous && Number.isFinite(previous.attempts) ? previous.attempts : 0) + 1,
      updatedAt: timestamp
    };
    if (!correct) {
      if (!state.wrong[questionId]) state.wrong[questionId] = { addedAt: timestamp };
    }
    return state.answers[questionId];
  }

  function setMastery(state, knowledgeId, mastered) {
    if (mastered) state.mastery[knowledgeId] = true;
    else delete state.mastery[knowledgeId];
  }

  function setQuestionMastery(state, questionId, mastered) {
    if (mastered) state.questionMastery[questionId] = true;
    else delete state.questionMastery[questionId];
  }

  function removeWrong(state, questionId) {
    delete state.wrong[questionId];
  }

  function filterQuestions(questions, filters) {
    const options = filters || {};
    const state = options.state || createState();
    const query = normalizeSearch(options.query || "");
    return questions.filter(function (question) {
      if (options.chapter && options.chapter !== "all" && question.chapterId !== options.chapter) return false;
      if (options.type && options.type !== "all" && question.type !== options.type) return false;
      if (options.status && options.status !== "all") {
        const status = answerStatus(options.state || createState(), question.id);
        if (status !== options.status) return false;
      }
      if (options.wrongOnly && !state.wrong[question.id]) return false;
      if (query && !normalizeSearch(question.stem).includes(query)) return false;
      return true;
    });
  }

  return {
    createState,
    normalizeState,
    allQuestions,
    answerStatus,
    chapterStats,
    overallStats,
    normalizeSearch,
    normalizeFillAnswer,
    gradeObjective,
    recordAnswer,
    setMastery,
    setQuestionMastery,
    removeWrong,
    filterQuestions
  };
});
