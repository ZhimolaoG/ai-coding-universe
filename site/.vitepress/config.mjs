import { defineConfig } from 'vitepress';

export default defineConfig({
  // 默认按 GitHub Pages 项目站点子路径部署；本地可用 DOCS_BASE=/ 覆盖。
  base: process.env.DOCS_BASE ?? '/ai-coding-universe/',
  lang: 'zh-CN',
  title: 'AI Coding Universe',
  description: '中文优先、跨 Agent 平台的 AI 编程工作流：十二个入口技能、轻量 CLI 与完整示例。',
  srcExclude: ['examples/**'],
  themeConfig: {
    nav: [
      { text: '指南', link: '/guide/quick-start', activeMatch: '/guide/' },
      { text: '命令参考', link: '/reference/skills/' },
      { text: '产物格式', link: '/reference/artifacts' },
      { text: '安装', link: '/guide/installation' },
      { text: '示例', link: '/guide/example' },
      {
        text: '项目',
        items: [
          { text: 'CLI 参考', link: '/guide/cli' },
          { text: '第一版范围与后续计划', link: '/guide/scope' },
          { text: '致谢与灵感来源', link: '/guide/acknowledgements' },
        ],
      },
    ],
    sidebar: [
      {
        text: '入门',
        items: [
          { text: '快速开始', link: '/guide/quick-start' },
          { text: '工作流总览', link: '/guide/workflow' },
          { text: '完整示例走查', link: '/guide/example' },
        ],
      },
      {
        text: '命令参考（十二个入口技能）',
        items: [
          { text: '总览', link: '/reference/skills/' },
          { text: '/acu-init 初始化', link: '/reference/skills/acu-init' },
          { text: '/acu-discuss 需求讨论', link: '/reference/skills/acu-discuss' },
          { text: '/acu-spec 规范设计', link: '/reference/skills/acu-spec' },
          { text: '/acu-prototype 验证原型', link: '/reference/skills/acu-prototype' },
          { text: '/acu-tasks 任务清单', link: '/reference/skills/acu-tasks' },
          { text: '/acu-implement 实现', link: '/reference/skills/acu-implement' },
          { text: '/acu-implement-with-test 逐任务测试闭环实现', link: '/reference/skills/acu-implement-with-test' },
          { text: '/acu-bugfix 缺陷定位与修复', link: '/reference/skills/acu-bugfix' },
          { text: '/acu-review 审核', link: '/reference/skills/acu-review' },
          { text: '/acu-commit 归档与提交', link: '/reference/skills/acu-commit' },
          { text: '/acu-push 推送', link: '/reference/skills/acu-push' },
          { text: '/acu-help 帮助', link: '/reference/skills/acu-help' },
        ],
      },
      {
        text: '产物与工具',
        items: [
          { text: '工作流产物格式', link: '/reference/artifacts' },
          { text: 'CLI 参考', link: '/guide/cli' },
          { text: '跨平台安装指南', link: '/guide/installation' },
        ],
      },
      {
        text: '项目',
        items: [
          { text: '第一版范围与后续计划', link: '/guide/scope' },
          { text: '致谢与灵感来源', link: '/guide/acknowledgements' },
        ],
      },
    ],
    outline: { level: [2, 3], label: '本页目录' },
    docFooter: { prev: '上一页', next: '下一页' },
    returnToTopLabel: '回到顶部',
    sidebarMenuLabel: '菜单',
    darkModeSwitchLabel: '外观',
    lightModeSwitchTitle: '切换到浅色模式',
    darkModeSwitchTitle: '切换到深色模式',
    langMenuLabel: '语言',
    footer: {
      message: '以 MIT 许可证发布 · 中文优先的 AI 编程工作流',
      copyright: 'Copyright © 2026 AI Coding Universe contributors',
    },
  },
});
