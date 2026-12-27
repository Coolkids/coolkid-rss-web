# Coolkid RSS Web

基于 Vue 3、TypeScript、Quasar 和 Vite 的响应式 RSS 阅读与自动下载管理界面。桌面端和移动端共用同一套路由、业务逻辑和 API 代码。

## 自动发布

推送到 `main` 时，若 `package.json` 顶层 `version` 发生变化，GitHub Actions 会运行类型检查、单元测试和生产构建。请同步更新 `package-lock.json`。例如版本 `2.0.5` 会生成标签 `v2.0.5`，Release 附件为 `coolkid-rss-web-v2.0.5.zip`，解压后根目录即含 `index.html`。

[发布流程](.github/workflows/release.yml) 在构建成功后使用内置的 `GITHUB_TOKEN` 创建标签和 Release。更新日志列出上一个可达版本标签之后至本次推送末尾的全部提交，包含标题、短 SHA 链接和完整对比链接。已有标签不会被移动，已发布的版本不会被覆盖。

## 环境要求

- Node.js 22 或更高版本（推荐当前 LTS）
- npm 10 或更高版本

## 安装与运行

```shell
npm install
npm run dev
```

开发服务默认运行在 `http://localhost:8080`，`/coolkid-rss` 请求会代理到配置的后端地址。

## 构建

```shell
npm run build
npm run build:staging
```

生产产物位于 `dist/spa`。项目使用 History 路由，部署服务器需要将未知路径回退到 `index.html`。

## 质量检查

```shell
npm run lint
npm run typecheck
npm run test:unit

# 浏览器运行验证（先构建，首次需安装 Playwright 的 Chromium）
npm run build
npx playwright install --only-shell chromium
npm run test:smoke
```

## 自动依赖更新与 CI

Dependabot 每天检查 npm 依赖及锁文件、每周检查 GitHub Actions 版本。Vue、Quasar、ESLint 和 Vitest 相关依赖分组更新，其他依赖分别创建 PR，便于定位兼容性问题。

所有发往 `main` 的 PR（包括 Dependabot）、main 提交及合并队列都会运行 **Dependency validation / Frontend checks and build**：

1. 使用 Node.js 24、`npm ci` 按锁文件安装依赖；
2. 执行 ESLint、TypeScript 类型检查和 Vitest 单元测试；
3. 构建生产和 staging 的 SPA 产物；
4. 两种产物均通过 Playwright 与 GitHub runner 预装的 Chrome 启动实际页面，使用本地模拟 API 验证 RSS 列表、阅读窗口、全部管理路由、History 路由和移动端导航，捕获页面运行错误。

浏览器测试无需真实后端、连接下载器或生产凭据。失败时自动上传日志和截图，保留 7 天。当前 ESLint 的格式警告不阻止 CI，错误会阻止。

若需要确保失败的依赖 PR 无法合并，请在 GitHub Settings → Rules → Rulesets 或 Branches 中为 `main` 创建分支保护规则，启用 Require a pull request before merging 和 Require status checks to pass，并选择 `Frontend checks and build`，禁止绕过。此设置需要仓库管理员权限。


## 配置

开发、staging 和生产环境变量分别位于 `.env.development`、`.env.staging` 和 `.env.production`。执行 `npm run build:staging` 时会额外加载 `.env.staging`。API 前缀默认为 `/coolkid-rss/api/`，可通过 `VITE_API_BASE_URL` 覆盖。
