# 缺少武将原图时的显示规则

在本机打开 [新月杀](http://127.0.0.1:8765/freekill)，进入「本机资源 → 画面」，选择将池，再点「仅看缺图」。列表按当前版本的武将内名筛选，已显示异版图的武将仍在缺图列表里。点缩略图可查看来源和图片键。

图鉴、选将和牌桌按下列顺序选择立绘。

1. 本版本的主图。专用头像位优先使用本版本的小头像。
2. 本版本可用的另一种尺寸。
3. 下表中逐项确认的同人物其他版本主图。图片带异版标识，详情和放大预览显示实际来源。
4. 江月原有的回退图。

导入相应版本的主图后重新检查资源，原图会自动获得优先权。异版映射仅改变渲染。选将提交、武将内名、体力、技能、台词和上游索引都沿用请求的那一版。没有借用其他版本的双将图、语音或技能图标。

## 已核对的对应关系

上游 `vendor/packages/freekill-core/ltk/core/general.lua` 中的 `General:initialize` 将双下划线之后的最后一段记为 `trueName`。`ltk/core/engine.lua` 按其归组。网页再用固定名单限制允许的组合，不会依据后缀或中文名自动猜测其他人物。十周年与手杀的武将名来自项目中的 `vendor/packages/<扩展>/pkg/<子包>/init.lua` 和导出的 [武将表](../web/rosters.js)。

下表均为 `general:` 后的内名。除卫瓘外，来源图可在 [固定资源索引](../web/free-resources.json) 的十周年包中核对，原始目录为 `image/generals/<来源内名>.jpg`。卫瓘的 `weiguan` 为另行提供的 OL 同内名版本，不属于该固定图片清单，只有本机实际提供时才会显示。

| 待补版本 | 目标内名 | 可用图 | 来源内名 |
| --- | --- | --- | --- |
| 谋孔融 | `tymou__kongrong` | 孔融 | `ty__kongrong` |
| 谋刘表 | `tymou__liubiao` | 界刘表 | `ty_ex__liubiao` |
| 谋孟获 | `tymou__menghuo` | 孟获 | `ty_sp__menghuo` |
| 谋卫瓘 | `tymou__weiguan` | 卫瓘 | `weiguan` |
| 谋兀突骨 | `tymou__wutugu` | 兀突骨 | `ty__wutugu` |
| 星典韦 | `tystar__dianwei` | 谋典韦 | `tymou__dianwei` |
| 星李儒 | `tystar__liru` | 界李儒 | `ty_ex__liru` |
| 星王允 | `tystar__wangyun` | 王允 | `ty__wangyun` |
| 威祝融 | `ty_wei__zhurong` | 祝融 | `ty_sp__zhurong` |
| 张梁 | `ty_ex__zhangliang` | 张梁 | `zhangliang` |
| 势陈矫 | `m_shi__chenjiao` | 陈矫 | `chenjiao` |
| 势高翔 | `m_shi__gaoxiang` | 高翔 | `gaoxiang` |
| 势文丑 | `m_shi__wenchou` | 星文丑 | `tystar__wenchou` |
| 势颜良 | `m_shi__yanliang` | 星颜良 | `tystar__yanliang` |
| 势张任 | `m_shi__zhangren` | 张任 | `ty__zhangren` |
| 疆陆抗 | `m_battlefield__lukang` | 武陆抗 | `wm__lukang` |
| 疆王濬 | `m_battlefield__wangjun` | 王濬 | `ty__wangjun` |
| 疆羊祜 | `m_battlefield__yanghu` | 羊祜 | `ty__yanghu` |

邓晚棠 `dengwantang`、谋潘璋 `tymou__panzhang`、势吕壹 `m_shi__lvyi` 没有可靠的替代单将图。潘璋马忠是双将，`luyi` 对应卢弈。将这些图片用于其他人会产生误导。

## 验证方法

```sh
node tests/portrait-variants.mjs
```

该离线测试使用模拟清单。它读取固定索引的图片键，核对优先级、实际来源、放大预览、只请求一次完整清单以及图片损坏后的回退。无需本机原包。下面是索引中的匹配数量，实际可用数量以本机素材和浏览器解码结果为准。

| 模拟清单 | 武将数 | 精确主图 | 同人物异版 | 仍用回退图 |
| --- | ---: | ---: | ---: | ---: |
| 标准 | 25 | 25 | 0 | 0 |
| 十周年含标准 | 618 | 606 | 9 | 3 |
| 手杀含标准 | 152 | 143 | 8 | 1 |
| 合并去重 | 745 | 724 | 17 | 4 |
| 合并并额外提供 OL 卫瓘 | 745 | 724 | 18 | 3 |

开发时可检查图片元素的 `data-art="alternate"`。`data-asset` 指向图片来源，`data-requested-asset` 指向当前武将。将池按钮上的 `data-covered` 只计精确主图，`data-avatar`、`data-alternate`、`data-fallback` 分别记录另外三类。图片解析只查已载入的资源映射，不对缺失内名发起网络探测，不复制或分发任何原包文件。
