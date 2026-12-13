// Preview stand-in for the background pictures: they travel inside the page.
import ringe from '../../public/backdrops/ringe.webp';
import rosetten from '../../public/backdrops/rosetten.webp';
import sonnen from '../../public/backdrops/sonnen.webp';
import boegen from '../../public/backdrops/boegen.webp';
import wellen from '../../public/backdrops/wellen.webp';
import baender from '../../public/backdrops/baender.webp';
import raster from '../../public/backdrops/raster.webp';
import ringeMini from '../../public/backdrops/ringe-mini.webp';
import rosettenMini from '../../public/backdrops/rosetten-mini.webp';
import sonnenMini from '../../public/backdrops/sonnen-mini.webp';
import boegenMini from '../../public/backdrops/boegen-mini.webp';
import wellenMini from '../../public/backdrops/wellen-mini.webp';
import baenderMini from '../../public/backdrops/baender-mini.webp';
import rasterMini from '../../public/backdrops/raster-mini.webp';

export const PICS: Record<string, { full: string; mini: string }> = {
  ringe: { full: ringe, mini: ringeMini },
  rosetten: { full: rosetten, mini: rosettenMini },
  sonnen: { full: sonnen, mini: sonnenMini },
  boegen: { full: boegen, mini: boegenMini },
  wellen: { full: wellen, mini: wellenMini },
  baender: { full: baender, mini: baenderMini },
  raster: { full: raster, mini: rasterMini },
};
