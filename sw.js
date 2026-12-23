// さんすうハウス offline support (service worker). See kazunoshima/PWA-BUILD.md.
// build.ps1 stamps the build version into the cache name and writes the precache list (page,
// manifest, icons, fonts.css and the font files the app's text needs).
// Never touches localStorage / IndexedDB: the child's records live there, not in this cache.
const PREFIX = 'kazunoshima-';
const CACHE = PREFIX + '20261224072735';
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './privacy.html',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './fonts/fonts.css',
  './room3d/room3d.js',
  './room3d/three.module.min.js',
  './room3d/tex/floor-wood.png',
  './room3d/tex/wallpaper-cream.png',
  './room3d/tex/frame-walnut.png',
  './room3d/tex/felt-cream.png',
  './fonts/fredoka-X7n64b87HvSqjb_WIi2yDCRwoQ_k7367_DWu89U.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.3.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.54.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.56.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.59.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.60.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.61.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.66.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.71.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.75.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.76.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.77.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.78.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.79.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.80.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.81.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.82.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.84.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.85.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.86.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.88.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.89.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.91.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.92.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.93.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.94.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.95.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.96.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.97.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.98.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.99.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.100.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.101.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.102.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.103.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.104.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.105.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.106.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.107.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.108.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.109.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.110.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.111.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.112.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.113.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.114.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.115.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.116.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.117.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.118.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtCOfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.119.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cGWtyO5Cb.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.3.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.54.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.56.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.59.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.60.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.61.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.66.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.71.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.75.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.76.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.77.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.78.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.79.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.80.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.81.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.82.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.84.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.85.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.86.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.88.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.89.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.91.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.92.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.93.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.94.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.95.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.96.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.97.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.98.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.99.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.100.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.101.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.102.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.103.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.104.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.105.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.106.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.107.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.108.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.109.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.110.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.111.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.112.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.113.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.114.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.115.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.116.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.117.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.118.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.119.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-cUW1yO5Cb.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.3.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.54.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.56.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.59.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.60.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.61.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.66.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.71.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.75.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.76.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.77.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.78.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.79.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.80.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.81.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.82.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.84.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.85.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.86.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.88.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.89.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.91.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.92.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.93.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.94.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.95.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.96.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.97.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.98.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.99.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.100.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.101.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.102.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.103.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.104.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.105.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.106.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.107.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.108.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.109.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.110.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.111.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.112.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.113.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.114.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.115.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.116.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.117.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.118.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9COfKK_7mX3yPCWUgO7n9RJZk8vDuG3WM.119.woff2',
  './fonts/zenmarugothic-o-0XIpIxzW5b-RxT-6A8jWAtCp-caW9yO5Cb.woff2'
];

self.addEventListener('install', e => {
  // cache: 'reload' skips the HTTP cache, so a stale index.html from the server's cache is never stored.
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(PRECACHE.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Only this app's own files (same origin and inside the service worker's folder).
  if (url.origin !== location.origin || !req.url.startsWith(self.registration.scope)) return;

  // (privacy.html is a page of its own: it takes the ordinary way below.)
  if (req.mode === 'navigate' && !url.pathname.endsWith('/privacy.html')) {
    // The page: the index.html that was stored together with this version's other files. It is never refreshed on its own:
    // a new page next to old files is a broken mix when an update stops half way. A new version arrives as a whole
    // (install above stores every file or nothing) and is used the next time the app is opened.
    e.respondWith(caches.open(CACHE).then(async cache => await cache.match('./index.html')
      || fetch(new Request('./index.html', { cache: 'no-cache' })).catch(() => Response.error())));
    return;
  }

  // Everything else: cache first; on a miss fetch it and keep successful answers (fonts used later land here).
  e.respondWith(caches.open(CACHE).then(async cache => {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch (err) {
      return Response.error();
    }
  }));
});
