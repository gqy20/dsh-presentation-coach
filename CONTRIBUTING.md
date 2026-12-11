# 开发与发布

使用 Node.js 24 和 package.json 指定的 pnpm 版本。在独立仓库根目录执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm pack --pack-destination .pack
```

提交说明采用 `类型(范围): 说明`。变更包入口或运行资源时，同步核对 package.json 的 exports、files 和 DSH bundle 声明，并用生成的 tgz 在独立的桌面配置中试装。

发布时更新 package.json 的版本号，为同一次提交打上对应的 `vX.Y.Z` 标签。GitHub Actions 校验标签、构建测试、检查安装包，并把同一份 tgz 和 SHA256SUMS 上传至 GitHub Release。
