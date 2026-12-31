# 《数据挖掘》复习网站源码

这是一个可离线打开的单文件复习网站，覆盖六章：

1. 数据挖掘基础概念
2. 数据预处理
3. 分类
4. 聚类
5. 关联分析
6. 离群点检测

当前内容为 44 个知识专题、65 道练习，其中计算题 23 道。网站支持章节学习、例题推导、练习判分、掌握勾选、组合筛选、题干搜索、错题重做、进度保存、打印和完成提示。

## 目录

```text
datamining_build/
├── data/
│   ├── meta.json       网站标题、考试说明、公式速查和素材说明
│   └── ch1.json～ch6.json
├── template.html       页面骨架
├── styles.css          页面样式与打印样式
├── review_core.js      进度、判分、筛选和错题等核心逻辑
├── app.js              路由、渲染和交互
├── build.py            校验并合并为单文件 HTML
├── test_review_core.js 核心逻辑测试，无需浏览器
├── test_dom_runtime.js DOM 流程测试，需要 linkedom
├── package.json        Node 测试依赖与命令
└── README.md
```

构建产物默认写入源码目录的上一级：

```text
../数据挖掘_复习网站.html
```

## 构建

要求 Python 3.10+，无第三方 Python 依赖。

```bash
cd datamining_build
python3 build.py
```

构建会检查六章顺序、知识点和题目 ID 是否唯一、题型字段是否完整、客观题答案索引是否越界、主观题是否有参考答案和步骤，以及计算题是否至少有三步推导。任何一项不通过都会中止，不会生成残缺网站。

## 修改内容

内容都在 `data/ch1.json`～`data/ch6.json` 中，不需要改页面代码。

### 知识卡

```json
{
  "id": "c3k1",
  "title": "信息熵",
  "priority": "必背公式",
  "blocks": [
    { "type": "formula", "text": "Entropy(S) = −Σ pⱼ log₂ pⱼ" },
    { "type": "p", "text": "说明文字" }
  ],
  "example": {
    "question": "例题题干",
    "steps": ["第一步", "第二步"],
    "answer": "参考答案",
    "note": "可选：待核实或易错说明"
  }
}
```

支持的正文块类型：`p`、`ul`、`ol`、`formula`、`note`、`table`。

### 题目

选择题和判断题使用从 0 开始的 `answerIndex`：

```json
{
  "id": "c3q1",
  "type": "选择题",
  "topic": "信息熵",
  "priority": "必考",
  "stem": "题干",
  "options": ["选项A", "选项B", "选项C", "选项D"],
  "answerIndex": 1,
  "explanation": "解析"
}
```

填空题使用可接受答案数组，判分时会忽略大小写、空白和常见标点差异：

```json
{
  "type": "填空题",
  "acceptedAnswers": ["Jaccard 系数", "杰卡德系数"]
}
```

简答题和计算题使用 `reference` 与 `steps`。计算题必须按“已知—公式—代入—结果”写足步骤，构建脚本会拒绝少于三步的计算题。

新增知识点或题目时，ID 不能与已有内容重复。每章至少要有一个知识卡和一道题。

## 测试

核心逻辑测试不依赖浏览器：

```bash
node test_review_core.js
```

DOM 流程测试需要安装 `linkedom`：

```bash
npm install
node test_dom_runtime.js
```

也可以直接运行：

```bash
npm test
```

DOM 测试覆盖首页、六章导航、掌握勾选、答错进入错题集、重做后订正、手动移出错题、题库筛选与搜索、全部完成弹窗和 localStorage 刷新恢复。测试默认读取上一级目录的 `数据挖掘_复习网站.html`，可用 `HTML_PATH` 指定其他构建产物。

## 内容说明

- 网站严格限定在用户提供的六章和复习提纲内，不补写未提供的教材章节。
- 例题中的自建数字用于练习公式，不代表考试真题。
- 对课件照片或视频中数值、坐标、权重不完全一致的地方，页面保留课件口径，同时按公式复核并标记「待核实」，不把疑似笔误当成确定结论。
- 第三、四、五章按必考大题重点组织，第二、六章保留公式计算。
