import type { ComponentType } from 'react';

import type { RaijinPullProps } from './index';

/** Browser and desktop: no pulling; RefreshScroll reloads through its ref. */
export const RaijinPullView = null as ComponentType<RaijinPullProps> | null;
