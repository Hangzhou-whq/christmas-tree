# GitHub Pages 开启（解决 404）

仓库：<https://github.com/Hangzhou-whq/christmas-tree>

## 方法一：用 docs 目录（最简单，推荐）

1. 打开 **Settings** → **Pages**
2. **Build and deployment** → **Source** 选 **Deploy from a branch**
3. **Branch**：`main`，文件夹选 **`/docs`**
4. 点 **Save**
5. 等 1～3 分钟，访问：**https://hangzhou-whq.github.io/christmas-tree/**

## 方法二：用 GitHub Actions

1. **Settings** → **Pages** → **Source** 选 **GitHub Actions**
2. 打开 **Actions** → **Deploy GitHub Pages** → **Run workflow**
3. 等绿色勾后再访问上面的链接

## 注意

- 不要只打开仓库里的 `index.html` 文件链接，必须用 **`*.github.io/christmas-tree/`** 整站地址。
- 若仍 404，看 **Settings → Pages** 是否出现绿色提示和 **Visit site**。