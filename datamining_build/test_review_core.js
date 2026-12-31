#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('./review_core.js');

const dataDir = path.join(__dirname, 'data');
const chapters = [];
for (let i = 1; i <= 6; i += 1) {
  chapters.push(JSON.parse(fs.readFileSync(path.join(dataDir, `ch${i}.json`), 'utf8')));
}
const questions = core.allQuestions(chapters);

// 状态归一化与容错
const fresh = core.createState();
assert.equal(fresh.version, 1);
assert.deepEqual(fresh.mastery, {});
assert.deepEqual(core.normalizeState(null), fresh);
const normalized = core.normalizeState({
  mastery: { a: true, b: false },
  answers: { a: { status: 'correct', attempts: 2 }, bad: { status: 'weird' } },
  wrong: { x: { addedAt: 10 } },
  questionMastery: { q: true }
});
assert.equal(normalized.mastery.a, true);
assert.equal(normalized.mastery.b, undefined, '取消掌握以删除键表示');
assert.equal(normalized.answers.a.status, 'correct');
assert.equal(normalized.answers.a.attempts, 2);
assert.equal(normalized.answers.bad, undefined);
assert.equal(normalized.wrong.x.addedAt, 10);
assert.equal(normalized.questionMastery.q, true);

// 客观题与填空判分
assert.equal(core.gradeObjective({ type: '选择题', answerIndex: 2 }, '2'), true);
assert.equal(core.gradeObjective({ type: '判断题', answerIndex: 0 }, 1), false);
assert.equal(core.gradeObjective({ type: '填空题', acceptedAnswers: ['Jaccard 系数', '杰卡德'] }, ' jaccard系数。'), true);
assert.equal(core.gradeObjective({ type: '填空题', acceptedAnswers: ['3.5'] }, '4'), false);

// 答题、错题与订正后保留记录
let state = core.createState();
const q = questions[0];
core.recordAnswer(state, q.id, false, 0, 100);
assert.equal(state.answers[q.id].status, 'wrong');
assert.equal(state.answers[q.id].attempts, 1);
assert.ok(state.wrong[q.id]);
core.recordAnswer(state, q.id, true, q.answerIndex ?? null, 200);
assert.equal(state.answers[q.id].status, 'correct');
assert.equal(state.answers[q.id].attempts, 2);
assert.ok(state.wrong[q.id], '答对后不应自动移出错题集');
core.setQuestionMastery(state, q.id, true);
assert.equal(state.questionMastery[q.id], true);
core.removeWrong(state, q.id);
assert.equal(state.wrong[q.id], undefined);
assert.equal(state.answers[q.id].status, 'correct', '移出错题不应清除答题记录');

// 掌握可取消
core.setMastery(state, 'k1', true);
assert.equal(state.mastery.k1, true);
core.setMastery(state, 'k1', false);
assert.equal(state.mastery.k1, undefined);

// 章节统计：主正确率分母为全章题数，同时提供已答正确率
const fixtureChapter = {
  id: 'cx', number: 9, title: '测试',
  knowledge: [{ id: 'k1' }, { id: 'k2' }],
  questions: [
    { id: 'q1', type: '选择题', stem: 'a' },
    { id: 'q2', type: '选择题', stem: 'b' },
    { id: 'q3', type: '选择题', stem: 'c' },
    { id: 'q4', type: '选择题', stem: 'd' }
  ]
};
let fixtureState = core.createState();
core.setMastery(fixtureState, 'k1', true);
core.recordAnswer(fixtureState, 'q1', true, 0);
core.recordAnswer(fixtureState, 'q2', false, 1);
let stats = core.chapterStats(fixtureChapter, fixtureState);
assert.equal(stats.knowledgeMastered, 1);
assert.equal(stats.knowledgeTotal, 2);
assert.equal(stats.correct, 1);
assert.equal(stats.answered, 2);
assert.equal(stats.accuracyPercent, 25);
assert.equal(stats.answeredAccuracyPercent, 50);
assert.equal(stats.wrong, 1);

// 组合筛选、题干搜索、答题状态与错题筛选
const filterQuestions = [
  { id: 'f1', chapterId: 'c1', chapterNumber: 1, type: '选择题', stem: 'KDD 步骤' },
  { id: 'f2', chapterId: 'c1', chapterNumber: 1, type: '计算题', stem: '信息增益' },
  { id: 'f3', chapterId: 'c2', chapterNumber: 2, type: '选择题', stem: 'Min-Max 规范化' }
];
let filterState = core.createState();
core.recordAnswer(filterState, 'f1', true, 0);
core.recordAnswer(filterState, 'f2', false, null);
assert.deepEqual(core.filterQuestions(filterQuestions, { chapter: 'c1' }).map(x => x.id), ['f1', 'f2']);
assert.deepEqual(core.filterQuestions(filterQuestions, { type: '选择题' }).map(x => x.id), ['f1', 'f3']);
assert.deepEqual(core.filterQuestions(filterQuestions, { chapter: 'c1', type: '计算题' }).map(x => x.id), ['f2']);
assert.deepEqual(core.filterQuestions(filterQuestions, { query: 'minmax' }).map(x => x.id), ['f3']);
assert.deepEqual(core.filterQuestions(filterQuestions, { status: 'correct', state: filterState }).map(x => x.id), ['f1']);
assert.deepEqual(core.filterQuestions(filterQuestions, { status: 'wrong', state: filterState }).map(x => x.id), ['f2']);
assert.deepEqual(core.filterQuestions(filterQuestions, { status: 'unanswered', state: filterState }).map(x => x.id), ['f3']);
assert.deepEqual(core.filterQuestions(filterQuestions, { wrongOnly: true, state: filterState }).map(x => x.id), ['f2']);

// 真实内容：ID 唯一、六章标签完整、全部完成判定严格
assert.equal(questions.length, 65);
assert.equal(new Set(questions.map(x => x.id)).size, 65);
for (const item of questions) {
  assert.ok(item.chapterId && item.chapterTitle && item.chapterLabel);
}
let completionState = core.createState();
const overallEmpty = core.overallStats(chapters, completionState);
assert.equal(overallEmpty.knowledgeTotal, 44);
assert.equal(overallEmpty.questionTotal, 65);
assert.equal(overallEmpty.allComplete, false);
for (const chapter of chapters) {
  for (const knowledge of chapter.knowledge) core.setMastery(completionState, knowledge.id, true);
}
assert.equal(core.overallStats(chapters, completionState).allComplete, false, '只掌握知识点不能完成');
for (const item of questions) core.recordAnswer(completionState, item.id, true, null);
const overallDone = core.overallStats(chapters, completionState);
assert.equal(overallDone.correct, 65);
assert.equal(overallDone.allComplete, true);
core.recordAnswer(completionState, questions[0].id, false, null);
assert.equal(core.overallStats(chapters, completionState).allComplete, false, '答错一题应立即取消全部完成');
core.recordAnswer(completionState, questions[0].id, true, null);
assert.equal(core.overallStats(chapters, completionState).allComplete, true);

console.log('review_core: 全部断言通过');
console.log(JSON.stringify({ knowledge: overallDone.knowledgeTotal, questions: overallDone.questionTotal, chapters: chapters.length }, null, 2));
