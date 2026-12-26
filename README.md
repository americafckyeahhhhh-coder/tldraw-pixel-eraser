# tldraw 像素橡皮擦 · Pixel Eraser

在 [tldraw.com](https://www.tldraw.com/) 上擦掉笔画的一部分。断开的两端仍能单独选中和移动。  
Erase part of a stroke on tldraw.com. The remaining pieces stay editable.

[安装用户脚本 · Install userscript](https://raw.githubusercontent.com/americafckyeahhhhh-coder/tldraw-pixel-eraser/HEAD/tldraw-pixel-eraser.user.js) · [下载篡改猴 ZIP · Download ZIP](https://raw.githubusercontent.com/americafckyeahhhhh-coder/tldraw-pixel-eraser/HEAD/tldraw-eraser.zip) · [English](#english)

![圆形擦头从三条彩色笔画中间划过，留下六段可编辑的笔画](./demo.gif)

## 安装

每个浏览器选择下面一种方式。安装后刷新可编辑的白板。

### 用户脚本（电脑浏览器或安卓 Firefox）

1. 安装 [Tampermonkey（篡改猴）](https://www.tampermonkey.net/)。安卓 Firefox 可从 [Mozilla 扩展商店](https://addons.mozilla.org/zh-CN/android/addon/tampermonkey/) 安装。
2. 在同一浏览器打开上方的 **安装用户脚本**，核对脚本名称和作用域后确认安装。
3. 如果看到了源码或下载提示，可以改用 **下载篡改猴 ZIP**。打开篡改猴的 **管理面板 → 实用工具 → 导入**，选择下载的 ZIP，无需解压。在新标签页确认导入。

### Edge 本地扩展（电脑）

1. 在本仓库顶部选择 **Code → Download ZIP**，解压整个仓库。
2. 打开 `edge://extensions/`，启用开发人员模式，选择 **加载解压缩的扩展**。
3. 选中直接包含 `manifest.json` 的文件夹，安装后保留该文件夹。上方的篡改猴 ZIP 仅供脚本管理器导入。

## 使用

点底栏原橡皮擦右边带三个小方块的按钮，或按 **Shift + E**。滑块可将擦头直径调到 2–72 像素，默认 20 像素。点一下或拖过笔画，再点按钮可切回原工具。按 **Ctrl + Z** 撤销整次擦除，拖动时按 **Esc** 取消。

- 支持手绘、荧光笔和线条。擦头切分矢量笔画，曲线工具画出的样条线切开后会转为折线。
- 图片、文字、箭头、几何图形、锁定内容和带填充的封闭笔画会保留。
- 在共享白板上，擦除结果会同步给协作者。工具按钮只会出现在安装了它的浏览器中。

这是独立的第三方工具。脚本仅匹配 `tldraw.com` 和 `www.tldraw.com`，自身不发送网络请求。网站更新可能影响按钮显示或擦除效果。已在桌面 Edge 和 Firefox 测试，并模拟了触控操作。安卓实机兼容性仍需验证。

## English

Install once per browser. Pick one method and reload an editable board.

- **Userscript** — Install [Tampermonkey](https://www.tampermonkey.net/) in your browser, then use the **Install userscript** link above. Firefox for Android users can get [Tampermonkey from Mozilla](https://addons.mozilla.org/android/addon/tampermonkey/). If the link opens as plain text, use **Download ZIP** and select the intact archive under **Dashboard → Utilities → Import from file**. Confirm in the new tab.
- **Edge desktop** — Use **Code → Download ZIP** to download the entire repository. Extract it, open `edge://extensions/`, enable Developer mode and choose **Load unpacked**. Select the directory containing `manifest.json` and keep it in place. The smaller userscript ZIP is for Tampermonkey only.

Click the eraser with three small squares next to the original eraser, or press **Shift + E**. Adjust its diameter from 2 to 72 px (default 20 px), then click or drag. Click the tool again to switch back. **Ctrl + Z** undoes a complete gesture. **Esc** cancels a drag.

Freehand strokes, highlights and lines are supported. Cut splines become polylines. Images, text, arrows, geometric shapes, locked content and filled closed strokes are left alone. Edits sync to collaborators through tldraw.

This unofficial tool only runs on tldraw.com and www.tldraw.com. The script makes no network requests of its own. Website updates may affect compatibility. Tested on desktop Edge and Firefox, including simulated touch. Physical Android devices have not been verified.

