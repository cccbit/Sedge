import { common } from './common';
import { core } from './core';
import { shell } from './shell';
import { settings } from './settings';
import { ui } from './ui';
import { editor } from './editor';
import { document } from './document';
import { markdown } from './markdown';
import { database } from './database';
import { board } from './board';
import { mindmap } from './mindmap';
import { errors } from './errors';
import type { zhCNResources } from '../zh-CN';

type DeepStringify<T> = {
  readonly [K in keyof T]: T[K] extends string ? string : DeepStringify<T[K]>;
};

export const enUSResources: DeepStringify<typeof zhCNResources> = {
  common,
  core,
  shell,
  settings,
  ui,
  editor,
  document,
  markdown,
  database,
  board,
  mindmap,
  errors,
};
