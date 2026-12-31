#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
let linkedom;
try {
  linkedom = require('linkedom');
} catch (error) {
  const fallback = process.env.LINKEDOM_PATH || '/tmp/dm-domtest/node_modules/linkedom';
  linkedom = require(fallback);
}
const { parseHTML } = linkedom;

const HTML_PATH = process.env.HTML_PATH || path.join(__dirname, '..', '数据挖掘_复习网站.html');
const html = fs.readFileSync(HTML_PATH, 'utf8');
const scriptMatches = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
assert.equal(scriptMatches.length, 3, '数据、核心逻辑和应用脚本应各一段');
const course = JSON.parse(scriptMatches[0][1]);
const coreCode = scriptMatches[1][1];
const appCode = scriptMatches[2][1];
const questionById = new Map();
for (const chapter of course.chapters) {
  for (const q of chapter.questions) questionById.set(q.id, q);
}

function makeHarness(storageData = {}) {
  const { window, document } = parseHTML(html);
  const values = new Map(Object.entries(storageData));
  const localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    clear() { values.clear(); }
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: localStorage });
  const location = { hash: '' };
  Object.defineProperty(window, 'location', { configurable: true, value: location });
  window.scrollTo = () => {};
  window.HTMLElement.prototype.showModal = function showModal() { this.open = true; };
  window.HTMLElement.prototype.close = function close() { this.open = false; };
  const sandbox = {
    window,
    document,
    location,
    localStorage,
    setTimeout,
    clearTimeout,
    console,
    Date,
    JSON,
    Math,
    Number,
    String,
    Array,
    Object,
    Boolean,
    RegExp,
    Set,
    Map
  };
  vm.createContext(sandbox);
  vm.runInContext(coreCode, sandbox, { filename: 'review_core.js' });
  window.ReviewCore = sandbox.ReviewCore;
  vm.runInContext(appCode, sandbox, { filename: 'app.js' });

  return {
    window,
    document,
    localStorage,
    values,
    route(hash) {
      window.location.hash = hash;
      window.dispatchEvent(new window.Event('hashchange'));
    },
    click(element) {
      assert.ok(element, '点击目标应存在');
      element.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
    },
    change(element) {
      element.dispatchEvent(new window.Event('change', { bubbles: true }));
    },
    input(element) {
      element.dispatchEvent(new window.Event('input', { bubbles: true }));
    },
    submit(form) {
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    },
    savedState() {
      return JSON.parse(localStorage.getItem(course.meta.storageKey));
    }
  };
}

function qCard(h, qid) {
  return h.document.querySelector(`[data-question-card="${qid}"]`);
}

function answerCorrectly(h, qid) {
  const q = questionById.get(qid);
  const card = qCard(h, qid);
  assert.ok(card, `题目卡片应存在：${qid}`);
  if (q.type === '简答题' || q.type === '计算题') {
    const button = card.querySelector('[data-self-grade="correct"]');
    if (button) h.click(button);
    return;
  }
  const form = card.querySelector('form.answer-form');
  if (!form) return; // 已答对的题无需重复作答
  if (q.type === '填空题') {
    const input = form.querySelector('input[name="fill"]');
    input.value = q.acceptedAnswers[0];
  } else {
    const option = form.querySelector(`input[name="answer"][value="${q.answerIndex}"]`);
    assert.ok(option, `正确选项应存在：${qid}`);
    option.checked = true;
  }
  h.submit(form);
}

const h = makeHarness();
const { document } = h;

// 首页与六章导航
assert.equal(document.querySelectorAll('.chapter-card').length, 6);
assert.equal(document.querySelectorAll('#side-nav .side-link').length, 6);
assert.match(document.querySelector('#app').textContent, /全部知识点掌握/);
assert.match(document.querySelector('#app').textContent, /0\s*\/\s*44/);

// 第三章渲染、掌握勾选持久化
h.route('#/chapter/c3');
assert.equal(document.querySelectorAll('.knowledge-card').length, 11);
assert.equal(document.querySelectorAll('.question-card').length, 15);
const firstMastery = document.querySelector('[data-mastery="c3k1"]');
firstMastery.checked = true;
h.change(firstMastery);
assert.equal(h.savedState().mastery.c3k1, true);
assert.match(document.querySelector('#chapter-progress').textContent, /1\s*\/\s*11/);

// 客观题先故意答错：自动进入错题集，再重做正确，错题仍保留直到手动移出
const firstChoice = course.chapters[2].questions.find(q => q.type === '选择题');
{
  const q = firstChoice;
  const form = qCard(h, q.id).querySelector('form.answer-form');
  const wrongIndex = (q.answerIndex + 1) % q.options.length;
  const option = form.querySelector(`input[name="answer"][value="${wrongIndex}"]`);
  option.checked = true;
  h.submit(form);
}
assert.equal(h.savedState().answers[firstChoice.id].status, 'wrong');
assert.ok(h.savedState().wrong[firstChoice.id]);
assert.match(qCard(h, firstChoice.id).textContent, /错题/);
assert.equal(document.querySelector('#wrong-bubble').textContent, '1');
assert.match(qCard(h, firstChoice.id).textContent, /答错/);

h.click(qCard(h, firstChoice.id).querySelector(`[data-redo="${firstChoice.id}"]`));
answerCorrectly(h, firstChoice.id);
assert.equal(h.savedState().answers[firstChoice.id].status, 'correct');
assert.ok(h.savedState().wrong[firstChoice.id]);
assert.match(qCard(h, firstChoice.id).textContent, /已订正/);

// 错题页筛选、重新作答和移出
h.route('#/wrong');
assert.equal(document.querySelectorAll('.question-card').length, 1);
assert.match(document.querySelector('#question-list').textContent, new RegExp(firstChoice.stem.slice(0, 8)));
h.click(document.querySelector('[data-remove-wrong][data-mark-mastered="false"]'));
assert.equal(h.savedState().wrong[firstChoice.id], undefined);
assert.equal(document.querySelectorAll('.question-card').length, 0);
assert.match(document.querySelector('#app').textContent, /错题集还是空的/);

// 全题库组合筛选和题干搜索
h.route('#/practice');
assert.equal(document.querySelectorAll('.question-card').length, 65);
const chapterFilter = document.querySelector('[data-filter="chapter"]');
Object.defineProperty(chapterFilter, 'value', { configurable: true, writable: true, value: 'c4' });
h.change(chapterFilter);
assert.equal(document.querySelectorAll('.question-card').length, 9);
const typeFilter = document.querySelector('[data-filter="type"]');
Object.defineProperty(typeFilter, 'value', { configurable: true, writable: true, value: '计算题' });
h.change(typeFilter);
assert.ok(document.querySelectorAll('.question-card').length >= 1);
for (const card of document.querySelectorAll('.question-card')) {
  assert.match(card.textContent, /计算题/);
}
const search = document.querySelector('[data-filter="query"]');
search.value = 'K-Means';
h.input(search);
for (const card of document.querySelectorAll('.question-card')) {
  assert.match(card.textContent, /K-Means|K-means|k 均值|K 均值/);
}

// 完成全部知识点与全部题目，验证精确鼓励语和弹窗
for (const chapter of course.chapters) {
  h.route(`#/chapter/${chapter.id}`);
  for (const knowledge of chapter.knowledge) {
    const box = document.querySelector(`[data-mastery="${knowledge.id}"]`);
    if (box && !box.checked) {
      box.checked = true;
      h.change(box);
    }
  }
  for (const q of chapter.questions) answerCorrectly(h, q.id);
}
const doneState = h.savedState();
assert.equal(Object.keys(doneState.mastery).length, 44);
assert.equal(Object.values(doneState.answers).filter(a => a.status === 'correct').length, 65);
assert.equal(document.querySelector('#completion-dialog').open, true);
assert.equal(document.querySelector('#completion-title').textContent, '恭喜您已完成全部复习！');
h.click(document.querySelector('#completion-close'));
assert.equal(document.querySelector('#completion-dialog').open, false);

// 刷新后从同一 localStorage 恢复
const reloaded = makeHarness({ [course.meta.storageKey]: JSON.stringify(doneState) });
assert.match(reloaded.document.querySelector('#app').textContent, /恭喜您已完成全部复习！/);
assert.match(reloaded.document.querySelector('#app').textContent, /65\s*\/\s*65/);

console.log('DOM runtime: 首页、章节、掌握、答题、错题、筛选、完成弹窗与刷新恢复全部通过');
