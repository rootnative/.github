<!--
  This file mirrors README.md of rootnative/rootnative.github.io (the landing site).
  This copy uses absolute raw.githubusercontent.com asset URLs, because a README here
  can't reach the assets of that repo; the site copy uses relative paths. When you
  edit one, sync the other.
-->

<a href="https://rootnative.org/"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/rootnative/rootnative.github.io/main/assets/readme-banner-dark.svg">
  <img src="https://raw.githubusercontent.com/rootnative/rootnative.github.io/main/assets/readme-banner-light.svg" alt="Root Native" width="100%">
</picture></a>

**Open-source packages for React Native and Expo.** A healthy app starts below the surface: Root Native builds the roots under it, from the web runtime, the components, the motion and the gestures to the tools around them.

[Website](https://rootnative.org/) · [Showcase](https://rootnative.org/showcase) · [Examples](https://github.com/raajnadar/waypoint) · [All repositories](https://github.com/orgs/rootnative/repositories)

### The core

A web runtime, components, animation and gestures: the interface and how it behaves. Each one works alone, and they work best together.

| Project | What it does | Install |
| :-- | :-- | :-- |
| [**web**](https://rootnative.org/web/)<br><img src="https://img.shields.io/npm/v/@rootnative/web?style=flat-square&label=&color=555" alt="npm version of @rootnative/web"> | A standalone web runtime for React Native. You write react-native, and it runs in the browser as a real web app. | `npm install @rootnative/web-expo` |
| [**ui**](https://rootnative.org/ui/)<br><img src="https://img.shields.io/npm/v/@rootnative/components?style=flat-square&label=&color=555" alt="npm version of @rootnative/components"> | Material Design 3 components that take any design system. Swap the theme, keep the API. | `npx rootnative create my-app` |
| [**inertia**](https://rootnative.org/inertia/)<br><img src="https://img.shields.io/npm/v/@rootnative/inertia?style=flat-square&label=&color=555" alt="npm version of @rootnative/inertia"> | Animations as props. No shared values, no worklets, no useAnimatedStyle to write. | `npx expo install @rootnative/inertia` |
| [**impulse**](https://rootnative.org/impulse/)<br><img src="https://img.shields.io/npm/v/@rootnative/impulse?style=flat-square&label=&color=555" alt="npm version of @rootnative/impulse"> | Gestures as intents. You write a tap, a drag or a long press, not a builder chain. | `npx expo install @rootnative/impulse` |

### More from Root Native

Tools for your builds and your layout checks, and games.

| Project | What it does | Install |
| :-- | :-- | :-- |
| [**devhub**](https://rootnative.org/devhub/)<br><img src="https://img.shields.io/npm/v/@rootnative/devhub?style=flat-square&label=&color=555" alt="npm version of @rootnative/devhub"> | Keep every Expo dev build on your machine. Find the one that matches your code, and launch it. | `npm install --global @rootnative/devhub` |
| [**loupe**](https://github.com/rootnative/loupe)<br><img src="https://img.shields.io/npm/v/@rootnative/loupe?style=flat-square&label=&color=555" alt="npm version of @rootnative/loupe"> | Layout checks for iOS and Android, built for AI agents. Your agent gets exact numbers, not a guess from a screenshot. | `npx -y @rootnative/loupe mcp` |
| [**game&#8209;engine**](https://github.com/rootnative/game-engine)<br><img src="https://img.shields.io/npm/v/@rootnative/game-engine?style=flat-square&label=&color=555" alt="npm version of @rootnative/game-engine"> | A 2D and 3D engine that runs inside Expo Go. No custom native build, no eject. | `npx expo install @rootnative/game-engine` |
