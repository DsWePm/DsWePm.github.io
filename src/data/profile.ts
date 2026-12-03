// Everything a visitor reads lives here. Text the visitor reads in both
// languages is written as { zh: '…', en: '…' }; a plain string is shown as is
// in both (names, codes, tool names).
import type { L } from '../composables/prefs'
import type { Collection } from './posts'

export interface Skill { name: string; level: number }
export interface Dossier {
  code: string
  title: L
  clearance: string
  summary: L
  skills: Skill[]
  entry?: { collection: Collection; slug: string }
  tags: string[]
  art: string          // key into src/data/asciiArt.ts, shown when there is no video
  video?: string       // path under public/, e.g. 'video/dossier-ml.mp4' (muted loop)
}
// grouped by year on the page: `year` if given, else the last year written in `when` (2021–2025 -> 2025)
export interface TimelineEntry { when: string; title: L; where: L; detail: L; kind: 'paper' | 'work' | 'edu' | 'project' | 'award'; year?: number }

export const profile = {
  name: 'DsWePm',
  handle: 'dswepm',
  github: 'DsWePm',                         // GitHub login (also used by scripts/fetch-github.mjs)
  role: 'AI Developer / Autonomous Driving' as L,
  location: 'Melbourne, AU',
  tagline: 'Signals from the bottom of the city.' as L,
  email: '',                                // shown in CHANNEL when set
  // `icon` is a key in src/data/brandIcons.ts
  links: [
    { label: 'GitHub', href: 'https://github.com/DsWePm', icon: 'github' },
    { label: 'Bilibili', href: 'https://space.bilibili.com/31988330', icon: 'bilibili' },
  ] as { label: string; href: string; icon?: string }[],
  about: {
    zh: [
      '墨尔本大学信息技术硕士在读，方向是人工智能；本科在中国地质大学（北京）读地球信息科学与技术（大数据与数字地球）。',
      '关心的是模型怎么从零搭起来、怎么在仿真里学会控制：从手写一个 GPT-2，到用 PID、SAC 和模仿学习训练一辆会循迹避障的小车。业余时间也写渲染器、做程序化建模。',
    ],
    en: [
      'Studying for a Master of Information Technology (Artificial Intelligence) at the University of Melbourne, after a B.Sc. in Geographic Information Science (Big Data & Digital Earth) at China University of Geosciences (Beijing).',
      'I care about building models from scratch and teaching them to control things in simulation: from a hand-written GPT-2 to a small car that learns to follow lanes and avoid obstacles with PID, SAC and imitation learning. On the side I write renderers and do procedural modelling.',
    ],
  } as L<string[]>,
  research: {
    zh: ['Transformer 与大语言模型的训练全流程', '强化学习与模仿学习在自动驾驶中的应用', 'World Model 与 AI Agent'],
    en: ['Training Transformers and large language models end to end', 'Reinforcement and imitation learning for autonomous driving', 'World models and AI agents'],
  } as L<string[]>,
  fields: [
    ['SUBJECT', 'DsWePm'],
    ['STATUS', 'MSc IT (AI) · in progress'],
    ['BASE', 'Melbourne, AU'],
    ['FOCUS', 'AI / Autonomous driving'],
  ] as [string, string][],
}

export const dossiers: Dossier[] = [
  {
    code: 'PIN-01', title: { zh: '后AI时代人类文明该何去何从', en: 'Where Does Civilization Go After AI?' }, clearance: 'L1', art: 'skyline',
    summary: {
      zh: '从近期 AI 科研进展出发，沿 115 个时间节点推演 2301 年以后的人类文明。',
      en: 'A forecast in 115 milestones, grounded in recent advances in AI and research.',
    },
    skills: [], tags: ['AI', '文明发展'],
    entry: { collection: 'log', slug: 'civilization-in-two-hundred-years' },
  },
  {
    code: 'FILE-01', title: 'LLM & Transformers', clearance: 'L3', art: 'brain',
    summary: {
      zh: '从零实现 GPT-2 风格的自回归语言模型：因果多头注意力、Pre-LN 残差块、权重共享，以及训练、断点续训与文本生成的完整流程。',
      en: 'A GPT-2-style autoregressive language model written from scratch: causal multi-head attention, Pre-LN residual blocks, tied weights, and the full loop of training, resumable checkpoints and text generation.',
    },
    skills: [{ name: 'PyTorch', level: 0.8 }, { name: 'Transformer / GPT-2', level: 0.75 }, { name: 'Training pipelines', level: 0.7 }],
    tags: ['pytorch', 'transformer', 'llm'],
  },
  {
    code: 'FILE-02', title: 'Reinforcement Learning', clearance: 'L3', art: 'eye',
    summary: {
      zh: 'AI for Robotics 课程项目。用 PID、SAC 和模仿学习控制小车沿单排锥桶行驶，分析它什么时候能绕过障碍、什么时候会越界或停下。',
      en: 'An AI for Robotics course project using PID, SAC and imitation learning to drive along a single row of cones and examine when the car passes obstacles, leaves the lane or stops.',
    },
    skills: [{ name: 'Soft Actor-Critic', level: 0.7 }, { name: 'Imitation learning', level: 0.65 }, { name: 'PID control', level: 0.7 }],
    tags: ['rl', 'sac', 'autonomous-driving'],
  },
  {
    code: 'FILE-03', title: 'Graphics & 3D', clearance: 'L2', art: 'tower', video: 'video/dossier-graphics.mp4',
    summary: {
      zh: 'Blender 程序化建模与 Cycles 渲染，three.js / GLSL 实时渲染，以及给 Minecraft Vulkan 后端写的光线追踪渲染器。',
      en: 'Procedural modelling and Cycles rendering in Blender, real-time rendering with three.js and GLSL, and a ray tracer for Minecraft\'s Vulkan backend.',
    },
    skills: [{ name: 'Blender / Python', level: 0.7 }, { name: 'GLSL', level: 0.6 }, { name: 'three.js', level: 0.65 }],
    tags: ['blender', 'webgl', 'ray-tracing'],
  },
  {
    code: 'FILE-04', title: 'Software Engineering', clearance: 'L2', art: 'circuit',
    summary: {
      zh: '用 Python 写模型模块、数据管线、训练循环与推理脚本；用 TypeScript / Vue 做前端，这个网站就是其中之一。',
      en: 'Python for model modules, data pipelines, training loops and inference scripts; TypeScript and Vue on the front end, this site included.',
    },
    skills: [{ name: 'Python', level: 0.8 }, { name: 'TypeScript / Vue', level: 0.65 }, { name: 'Git / Linux', level: 0.7 }],
    tags: ['python', 'typescript', 'vue'],
  },
  {
    code: 'FILE-05', title: 'World Models & Agents', clearance: 'L1', art: 'paper',
    summary: {
      zh: '正在了解 World Model 与 AI Agent：模型如何预测环境、Agent 如何调用工具完成任务，以及常用机器学习算法。',
      en: 'Currently learning about world models and AI agents: how a model predicts its environment, how an agent uses tools to get a task done, and the common machine-learning algorithms.',
    },
    skills: [{ name: 'World Models', level: 0.45 }, { name: 'AI Agents', level: 0.5 }, { name: 'Classic ML', level: 0.6 }],
    tags: ['world-model', 'agents'],
  },
]

export const timeline: TimelineEntry[] = [
  { when: '2026.02 – 2027.12', year: 2026, title: 'Master of Information Technology (AI)', where: 'University of Melbourne',
    detail: { zh: '信息技术硕士，人工智能方向，在读。', en: 'Master of IT, artificial intelligence track, in progress.' }, kind: 'edu' },
  { when: '2026', title: { zh: 'Homepage / 雨城裂缝', en: 'Homepage / Rain-city crack' }, where: { zh: '个人项目', en: 'Personal project' },
    detail: { zh: 'Blender 程序化城市、Cycles 预渲染的自由落体，Vue 3 + three.js 接回网页。', en: 'A procedural city in Blender, a Cycles-rendered free fall, brought back to the web with Vue 3 and three.js.' }, kind: 'project' },
  { when: '2026', title: 'Fluorite', where: 'Open source',
    detail: { zh: 'Minecraft 26.2 Vulkan 后端的光线追踪渲染器。', en: 'A ray-traced renderer for Minecraft 26.2\'s Vulkan backend.' }, kind: 'project' },
  { when: '2020.09 – 2024.07', title: 'B.Sc. Geographic Information Science', where: 'China University of Geosciences (Beijing)',
    detail: { zh: '地球信息科学与技术（大数据与数字地球）。', en: 'Geographic information science and technology (Big Data & Digital Earth).' }, kind: 'edu' },
  { when: '2023.10', title: { zh: '囹圄', en: 'Lingyu' }, where: 'Bilibili',
    detail: { zh: '3D 渲染练习短片，77 秒。', en: 'A 77-second 3D rendering practice short.' }, kind: 'project' },
  { when: '2021', title: { zh: '专业三等奖学金', en: 'Third-class academic scholarship' }, where: 'China University of Geosciences (Beijing)',
    detail: { zh: '2021 年度专业三等奖学金。', en: 'Third-class scholarship of the major, 2021.' }, kind: 'award' },
]
