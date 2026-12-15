# 墨笺 · MoJian

在浏览器里把英文段落排成模拟手写笔记。程序自带四线三格练习纸和原创故事 *The Midnight Bell*，支持标题、分段、自动换页与英文标点。所有排版和导出都在本机完成。

**离线使用**　下载 [MoJian.html](output/MoJian.html) 的原始文件，在 Edge 或 Chrome 中打开。Windows 用户也可以下载整个仓库并双击 `启动墨笺.cmd`。

![练习纸预览](examples/preview.png)

[第五版计划](docs/V5-PLAN.md) · [笔迹引擎](docs/ENGINE.md) · [版本记录](docs/CHANGELOG.md)

## 书写与导出

- 在左侧输入英文标题与正文，或者导入 UTF-8 文本。标题留空时第一行直接写正文。
- 选择舒展衡水体、精致衡水体、经典衡水体或自然手写体。舒展衡水体默认书写节奏为 60%，设为 0% 可恢复精致衡水体的排版和笔迹。
- 「标准」采用 100% 字号和 1.2 pt 笔画，「紧凑」采用 80% 字号和 1.05 pt 笔画。墨色、字形、倾斜、缩进与笔压均可调整。
- 支持撤销、重做和本地草稿。浏览器的本地存储可能受限，重要内容请另存原文。
- PDF 保留矢量笔迹，可按原稿或 A4 尺寸导出。PNG 为每页 2380 × 3368 像素，多页自动打包为 ZIP。笔迹为程序模拟。

## 开发

使用 Node.js 24 和 npm，在项目根目录运行以下命令。

```sh
npm ci
npm run dev
npm test
npm run example
```

`npm run build` 构建离线单文件。测试会自动重新构建。`npm run paper` 根据页内坐标重新绘制练习纸。`npm run example` 输出示例首页和 PDF 到 examples 目录。
