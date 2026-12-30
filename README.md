# Lumbar Pedicle Screw Trainer (L1–L5) — Trajectory Lab V2 Bilingual Edition

**腰椎椎弓根螺钉训练器（L1–L5）· 轨迹实验室 V2 双语版**

Keywords / 关键词: `lumbar pedicle screw trainer`, `spine surgery simulation`, `Gertzbein-Robbins grading`, `WebGL`, `Three.js`, `CT anatomy`, `TotalSegmentator`, `offline single-file HTML`, `bilingual`, `Chinese`, `English`, `腰椎椎弓根螺钉`, `脊柱教学模拟`.

> **Educational use only / 仅用于教学演示**：The CT image is from a single de-identified case. Simulation outputs are **not** clinically validated and must **not** be used for diagnosis, treatment, or clinical surgical planning.  
> 影像来自单一去标识化病例，模拟结果未经临床验证，不可用于诊断、治疗或临床手术规划。

---

## Overview / 简介

Adapted from [Trajectory Lab by @zaid](https://claude.ai/artifact/5P4NvsDiwWaoUaTGWUvSpH), this V2 standalone copy adds a **中文 / English** language toggle while preserving the original anatomical data, 3D simulation behavior, and Gertzbein–Robbins grading logic.

本项目基于 [@zaid 的 Trajectory Lab 原作](https://claude.ai/artifact/5P4NvsDiwWaoUaTGWUvSpH) V2 独立副本制作，新增 **中文 / English** 实时切换按钮，保留原有三维解剖数据、模拟置钉行为与 Gertzbein–Robbins 分级规则。切换语言不会丢失当前训练状态（节段、侧别、视角、进钉点、角度、螺钉尺寸及手术室练习记录）。

---

## Features / 功能

- **Bilingual UI (中文 / English)**: Translates all static labels, dynamic feedback, CT slice annotations, hints, and ARIA accessibility labels without resetting training state.
- **Plan Mode / 模拟规划**: Defaults to L4 right. Click or tap the posterior bone surface to place an entry point; drag the blue handle, use sliders/steppers, or drag directly on the axial/sagittal CT slices to aim. Real-time feedback includes Gertzbein–Robbins grade, thecal sac/nerve root clearance, vertebral body cortex/endplate checks, and great-vessel proximity notes.
- **OR Practice Mode / 手术室练习**: Hides CT slices, sample screw, and neural overlays until you press **Check screw / 检查螺钉**. Tracks session attempts in memory (cleared on page reload).
- **3D & OR Views / 视角与显示**: Switch between horizontal **OR view / 手术视角** (head left, patient right up) and **Free 3D / 自由 3D** (orbit + zoom). Toggle **X-ray / 骨骼透视**, **Nerves / 神经结构**, and **Sample / 示范螺钉**.
- **Responsive Layout / 移动适配**: Side-by-side CT slices and sticky status dock on narrower screens/mobile devices.

---

## Offline Usage / 离线运行

Open `dist/index.html` directly in a modern browser that supports **WebGL** and **DecompressionStream** (recent Edge, Chrome, Firefox, or Safari). All 3D meshes, CT volumes, fonts, and rendering libraries are embedded in the single HTML file—no network access or installation required.

直接用支持 WebGL 和 DecompressionStream 的新版浏览器打开 `dist/index.html`。三维模型、CT 数据、字体与渲染库均已内嵌，可离线单文件运行。

---

## Build / 构建

No npm packages or internet access are needed. Run from this directory:

无需安装第三方依赖或联网，在本目录运行：

```sh
node build.mjs
```

This validates the scripts and volume metadata, then packages `src/` into `dist/index.html`.

- `src/template.html` & `src/style.css`: HTML structure and responsive styles.
- `src/trainer.js`: 3D scene, CT slice rendering, interaction, bilingual i18n, and feedback.
- `src/anatomy.js`: Original voxel lookup, geometry, and simulation scoring engine.
- `src/anatomy/`: Metadata (`meta.json`) and compressed CT/label/mesh volumes (`.deflate`).
- `src/vendor/`: Three.js r128 & `OrbitControls.js` (`three.license`).
- `src/fonts/`: Barlow, Barlow Semi Condensed, IBM Plex Mono (`*.license`).

---

## Attribution & Licensing / 署名与许可

Third-party assets and original contributions are kept **strictly separate**:

1. **CT Data & Derived Anatomy (`src/anatomy/`) — CC BY-SA 4.0**  
   Source: [Medical Segmentation Decathlon](http://medicaldecathlon.com/), Task03 Liver, case `liver_100` (de-identified). Vertebrae segmented by @zaid using [TotalSegmentator](https://github.com/wasserth/TotalSegmentator). Shared under [Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)](https://creativecommons.org/licenses/by-sa/4.0/).

2. **Three.js r128 & OrbitControls (`src/vendor/`) — MIT License**  
   Copyright 2010–2021 three.js authors. See `src/vendor/three.license`.

3. **Fonts (`src/fonts/`) — SIL Open Font License 1.1**  
   Barlow & Barlow Semi Condensed (The Barlow Project Authors) and IBM Plex Mono (IBM Corp.). See `src/fonts/barlow.license`, `src/fonts/barlowsemicondensed.license`, and `src/fonts/ibmplexmono.license`.

4. **Upstream Code (`@zaid` / Trajectory Lab) — License Pending Confirmation**  
   Attributed to [@zaid's Trajectory Lab](https://claude.ai/artifact/5P4NvsDiwWaoUaTGWUvSpH). **No explicit redistribution license file or license header for the original upstream code was found in this workspace.** Users must verify redistribution terms with the upstream author before public republishing.

5. **Original Contributions by DocAiHub (Bilingual UI, Translations & Documentation)**  
   - **English**: Original additions in this copy belonging to **DocAiHub** (including the bilingual UI layer, Chinese/English translations, and bilingual documentation) require **attribution to DocAiHub** and are licensed for **non-commercial use only**. This restriction applies **solely** to DocAiHub's own original additions and does **not** apply to, restrict, or override third-party CC BY-SA 4.0, MIT, or SIL OFL 1.1 materials, nor does it assert rights over upstream `@zaid` code (whose redistribution license remains pending confirmation).
   - **中文**：本副本中属于 **DocAiHub** 的原创新增部分（包括双语 UI 层、中英文翻译文案及双语文档）要求**署名 DocAiHub**，且**禁止商用**。该限制**仅适用于** DocAiHub 自身的原创新增部分，**不适用于**、也不限制或覆盖第三方 CC BY-SA 4.0、MIT、SIL OFL 1.1 材料，亦不对 `@zaid` 的上游代码（再发布许可仍待确认）主张权利。
