# 过程叙述视觉区分（方案 C）

## 一、现状

DSH 里「过程叙述」和「最终回答」在协议层是同一种东西：assistant 消息里的 `text` 块。宿主 `AssistantMarkdown.tsx` 对两者走同一个 `MarkdownText` 分支，字体、字号、行高、颜色、块间距全部相同。DOM 上唯一的差别是宿主自己写的属性：

| 属性 | 过程叙述 | 最终回答 |
| --- | --- | --- |
| `data-chat-flow-kind` | `assistant-step` | `assistant-step` |
| `data-chat-group-part` | `response` | `response` |
| `data-turn-process-member` | `"true"` | 无该属性（`null`） |

实测确认：当前会话可见的 18 个 assistant 节点中，15 个 `member="true"`（过程叙述，平均高 99px），3 个无该属性（最终回答，平均高 524px）。选择器命中数 15，与预期一致。

因此在现有插件能力范围内，唯一可行的区分手段是**客户端注入 CSS**（方案 B），命中 `[data-turn-process-member="true"][data-chat-group-part="response"]`。

另一条实测结论：本机聊天界面用了自定义皮肤（类名 `bt-bubble`、`bt-msg` 等），其样式优先级高于默认值，**所有覆盖必须带 `!important`**，否则不生效。这一点已用带与不带 `!important` 的两轮注入验证。

## 二、目标

在聊天时间线里，让用户滚动时一眼分清「过程叙述」和「最终回答」的边界。

采用方案 C：竖线 + 淡底 + 小一号字，三重叠加。理由是仅靠降色（方案 A）反差偏弱，扫视时仍会滑过；字号差异比颜色差异更容易被眼睛捕捉。

明确不做的事：

- 不改最终回答的任何样式；
- 不改 `reasoning`（思考）块的样式；
- 不改变消息顺序、折叠行为、任何宿主设置；
- 不写 profile 配置之外的状态。

## 三、视觉规格

作用对象：`[data-chat-flow-kind="assistant-step"][data-turn-process-member="true"][data-chat-group-part="response"]` 内的正文容器。

| 属性 | 值 | 说明 |
| --- | --- | --- |
| 左边框 | `2px solid var(--dsw-alias-label-caption, rgba(20,20,20,.16))` | 借用宿主主题色，深浅模式自适应 |
| 背景 | `var(--dsw-alias-interactive-bg-hover, rgba(20,20,20,.025))` | 极浅底，宿主 hover 色本身已足够淡 |
| 圆角 | `0 6px 6px 0` | 左侧贴竖线不圆，右侧圆角 |
| 左内边距 | `13px` | 竖线与文字留白 |
| 竖向内边距 | `9px` | 上下各 9px，段落不贴边 |
| 文字色 | `var(--dsw-alias-label-tertiary, rgba(20,20,20,.6))` | 比正文低一档 |
| 字号 | `13.5px` | 相对 `--dsh-content-font-size`（14px）约 0.96 倍 |
| 行高 | `1.62` | 略紧于正文 1.66，小字号下更整齐 |

字号用固定 `13.5px` 而非 `calc()` 相对缩放：宿主正文基准是 14px，用户在设置里改字号时过程叙述应跟着走。实现时用 `font-size: calc(var(--dsh-content-font-size, 14px) * 0.96)`，保证跟随。

设置项联动：`enabled: false` 或新增开关关闭时，不注入任何 CSS。

## 四、改动清单

### 4.1 `lib/index.js`（宿主 Config）

新增一个 volatile 字段，供设置页读写、并作为注入开关的持久化载体：

```
distinguishProcess: z.boolean().default(true).volatile(),
```

默认 `true`：这是用户明确要的效果，装上即生效。但设置页可关。

### 4.2 `lib/core.js`（宿主逻辑）

1. `resolveConfig()` 增加 `distinguishProcess` 的布尔校验与默认值，写入返回值。
2. 常量区新增 `DISTINGUISH_PROCESS_DEFAULT = true` 并在 `index.js` 的导出清单里补上。

宿主侧不注入 CSS —— 样式只属于浏览器端。`buildPreview()` 不受影响（它预览的是提示词，与样式无关）。

### 4.3 `lib/client.js`（浏览器端）

1. **常量**：`EDITABLE` 加入 `distinguishProcess`；`DEFAULTS` 加入 `distinguishProcess: true`。
2. **样式表生成函数** `processStyleCss()`：返回上面第三节的 CSS 字符串。选择器与第三节一致，全部声明带 `!important`。
3. **注入函数** `ensureProcessStyle(on)`：
   - `on === true`：若 `<style id="dsh-interim-narration-process">` 不存在则创建并写入 CSS；
   - `on === false`：若存在则移除；
   - 在 `apply()` 里注册一个 `ctx.effect`，读取当前配置快照并调用；配置变化时（`scope.subscribe`）重新应用。
4. **设置页控件**：加到「显示」标签页（现有 `visibility` 块所在），一行开关：
   - 标签：「区分过程叙述与最终回答」
   - 说明：「给过程叙述加左侧竖线、淡底和小一号字，滚动时更容易分清从哪里开始。」
5. **字典**：`zh` / `en` 各补 `distinguishProcess` 与 `distinguishProcessHint` 两个键。

### 4.4 测试

- `test/client-smoke.mjs`：断言 `EDITABLE` 含 `distinguishProcess`、`DEFAULTS` 为 `true`、`processStyleCss()` 含三条关键声明且带 `!important`。
- `test/smoke.mjs`：断言 `resolveConfig()` 对 `distinguishProcess` 的默认值与类型校验。

### 4.5 文档

- `README.md` 配置表补一行；
- `CHANGELOG.md` 顶部加条目（1.2.0，minor：新增配置项，旧用法不受影响）；
- `package.json` 版本号 → `1.2.0`，同步 `lib/core.js` 的 `VERSION` 与 `lib/client.js` 的 `PLUGIN_VERSION`。

## 四.六、流式期间的误染色（v1.2.1 修复）

### 现象

agent 输出正文时，那段正文会短暂显示成过程叙述样式（竖线、浅底、小字），正文输出完毕后自动恢复。

### 根因（源码 + 实测）

宿主靠 `answerAnchorSeq` 判断过程区范围，而该值只在最终答案落定后生成：

- `turn-process.ts` 的 `isFinalAssistant()` 要求 `finalNode !== undefined`
- `assistant.ts` 的 `finalNode()` 由完整的 `assistant/message` 事件生成，流式中恒为 `undefined`
- 于是 `answerAnchorSeq` 为 `null`，`ChatNodeSeat.tsx` 里 `liveProcess` 恒真，整轮所有行都被标为 `data-turn-process-member="true"`

实测：同一节点、文本完全相同，`member` 属性在落定瞬间从 `true` 翻成 `null`。

这是宿主的既有设计（整轮结束前过程面板需强制展开），不是 bug。

### 修复

样式不再直接选宿主的 `data-turn-process-member`，改为选插件自己的标记 `data-interim-narration-note="1"`，标记由 `syncNarrationMarks()` 决定：

一行算过程叙述，须同时满足「宿主标为过程成员」和「它不可能再变成本轮回答」。后者的两种情形：

1. 本轮已有答案行（宿主已落定）；
2. 该行后面还有别的 response 行——回答永远是最后一行。

流式中最后一行的身份未定，因此不打标记，答案从此不会闪成过程样式；而前面的过程叙述在后一条出现时立即染色，无需等整轮结束。

### 标记的持续维护

`observeNarrationMarks()` 用 MutationObserver 监听，`requestAnimationFrame` 合并高频回调（流式每秒变动几十次，每帧最多重算一次）。`attributeFilter` 只含宿主的三个属性，不含插件自己的标记属性，因此写入标记不会触发自身回调。

### 已实测排除的方案

| 方案 | 实测结果 |
| --- | --- |
| `[data-streaming]` 守卫 | 密集采样覆盖完整流式过程，该属性一次未出现 |
| `data-bt-message-id` 缺失守卫 | 历史过程叙述行也带该属性，无法区分 |
| CSS `:has(~ 后续答案行)` | 共同父级含 12 个轮次，跨轮误匹配 |
| `[data-turn-process]` 按钮 | 当前皮肤不渲染，数量为 0 |
| `.bt-astack` 单轮容器 | 每行独立一个，不构成同轮分组 |

## 四.七、选择器改为经典界面的稳定锚点（v1.2.2）

### 此前的错误

v1.2.0 / v1.2.1 的样式选择器写的是 `.bt-bubble`，那是 **DS Bot 皮肤的类名**，在 DSH 经典界面里数量为 0，所以那两版在经典界面完全不生效。之前的验证全部在 DS Bot 会话里做，因此没有暴露。

### 经典界面的真实结构

一行 assistant 文本的 DOM 路径：

```
div.tnXGgG_flowItem                      ← 带 data-chat-turn / data-turn-process-member 等
  div
    div.XNZzAa_root
      div.XNZzAa_body
        div._markdown_13jw0_5            ← 带 data-text-interaction-source
          p
```

两类类名都不可用作选择器：

- `XNZzAa_*`、`_markdown_13jw0_5` 是 CSS Module 哈希，DSH 重新构建就会变；
- `.bt-bubble` 属于第三方皮肤，经典界面没有。

`data-message-bubble` 只出现在用户消息气泡上，agent 行覆盖率为 0。

### 现在使用的锚点

`[data-text-interaction-source]` —— DSH 自己的语义属性，实测覆盖 24/24 过程叙述行、9/10 答案行。样式规则：

```css
[data-interim-narration-note="1"] [data-text-interaction-source] { ... }
```

### 经典界面的折叠行为

经典界面默认把过程叙述折叠进「已完成，用时 N 秒 / 完成了分析」这类折叠头下面。实测数据：第 34 轮共 5 个 response 行，折叠状态下可见 1 行（最终答案），展开后 5 行全部可见且样式正常。

折叠只是视觉隐藏，行仍在 DOM 中并被正确标记（第 34 轮 5 行中 4 个过程行均带标记）。因此标记逻辑不受折叠影响。

## 五、验收标准

1. `npm test` 三套测试全绿。
2. 真机：装 `link:` 后刷新页面，聊天里过程叙述出现竖线 + 淡底 + 小字，最终回答不变。
3. 真机：设置页关掉开关，样式立即消失；重新打开立即恢复。
4. 深色模式下竖线、底色、文字色仍可辨（借用主题变量，理论上自适应，需实测确认）。
5. 样式失效时（DSH 升级改了属性名）表现为无样式，不影响任何功能。

## 六、已知风险

CSS 依赖宿主内部属性名 `data-turn-process-member` 与 `data-chat-group-part`。它们是 ui-chat 的实现细节，不是公开 API，DSH 升级可能改名。失效表现是样式静默不生效，不会报错、不会破坏功能。应对方式：升级后若发现样式消失，重新核对属性名并更新选择器。
