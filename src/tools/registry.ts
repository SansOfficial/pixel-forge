import type { Tool } from './types';
import aiGen from './ai-gen';
import character from './character';
import tileset from './tileset';
import effects from './effects';
import pixelate from './pixelate';
import bgRemove from './bg-remove';
import palette from './palette';
import spriteSheet from './sprite-sheet';
import videoFrames from './video-frames';
import editor from './editor';

export const TOOLS: Tool[] = [aiGen, character, tileset, effects, pixelate, bgRemove, palette, editor, spriteSheet, videoFrames];
