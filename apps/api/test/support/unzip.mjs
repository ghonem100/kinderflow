import { unzip as unzipBytes } from '../../../../tooling/archive/open.mjs';

/** The files of a ZIP, as texts. */
export const unzip = (zip) =>
  Object.fromEntries([...unzipBytes(zip)].map(([name, bytes]) => [name, bytes.toString()]));
