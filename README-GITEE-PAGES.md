# 在线部署说明

> **重要（2024 起）**：Gitee 官方已 **下线免费 Pages**，仓库里就算有 `docs/` 也无法用 `*.gitee.io` 打开，会 **404**。代码仍可放在 Gitee 备份；**要浏览器直接打开效果，请用下面的 GitHub Pages 或其它托管**。

---

# ~~Gitee Pages~~（已不可用，仅作存档）

# GitHub Pages（推荐，打开即玩）

1. 把仓库同步到 **GitHub**（可新建仓库，或 push 到已有 `origin`）。
2. GitHub 仓库 → **Settings** → **Pages** → **Build and deployment** → Source 选 **GitHub Actions**。
3. 推送 `main` 分支（含 `.github/workflows/github-pages.yml`），等 Actions 绿灯。
4. 访问：`https://<GitHub用户名>.github.io/christmas-tree/`

本地构建命令不变：`npm run build:gitee`（生成 `docs/`，CI 也会自动构建）。

---

## ~~1. 在 Gitee 建仓库~~

1. 登录 [Gitee](https://gitee.com) → **新建仓库**
2. 仓库名建议：`christmas-tree`（与脚本默认一致）
3. **不要**勾选「使用 README 初始化」（若本地已有代码）

## 2. 本地构建静态页

```bash
cd christmas-tree
npm install
npm run build:gitee
```

会在项目里生成 **`docs/`** 文件夹（即网站根目录）。

若仓库名不是 `christmas-tree`，构建前设置：

```bash
# PowerShell
$env:GITEE_REPO_NAME="你的仓库名"
npm run build:gitee
```

## 3. 推送到 Gitee

```bash
git add -A
git commit -m "Deploy Gitee Pages"
git remote add gitee https://gitee.com/你的用户名/仓库名.git
git push -u gitee main
```

（若已添加过 `gitee` 远程，执行 `git push gitee main` 即可。）

## 4. 开启 Pages

仓库 → **服务** → **Gitee Pages** → **启动**

- 分支：`main`（或 `master`）
- 目录：**`/docs`**
- 保存并等待部署（约 1～3 分钟）

访问地址：

```text
https://你的用户名.gitee.io/仓库名/
```

例如：`https://zhangsan.gitee.io/christmas-tree/`

## 5. 以后更新

改完代码后：

```bash
npm run build:gitee
git add -A
git commit -m "Update site"
git push gitee main
```

到 Gitee Pages 里点 **更新**（若未自动更新）。

## 说明

- 手势识别需 HTTPS 与摄像头权限；用 **DEBUG** 可开调试。
- 页面资源路径已按 Gitee 子路径 `/仓库名/` 配置，请用完整 Pages 地址打开，不要只打开仓库文件页。