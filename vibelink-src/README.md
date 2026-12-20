# VibeLink — исходники

Соцсеть в духе первой версии TheFacebook (2004) с вашим портретом в логотипе.

- `index.html` — единственная исходная страница (вся вёрстка, стили и скрипт).
- `assets/owner.jpg` — исходник аватара. `tools/prepare-images.ps1` делает из него `assets/portrait.jpg` (448×676, для профиля) и `assets/thumb.jpg` (240×240, для миниатюр). В `index.html` они подключены через `<template id="vl-assets">`, и сборщик `site.cjs bundle` сам вшивает их в итоговый `vibelink.html` как data URL. Логотип, знак V в шапке и значок профиля — векторные, без фотографии.
- `assets/` — оригинал фото (`owner.jpg`), обработанные картинки и оба референса.
- `../vibelink.html` — собранный самодостаточный файл (открывается двойным кликом, без интернета).

## Команды

```powershell
# пересобрать изображения из assets/owner.jpg (портрет, миниатюра и assets.js)
powershell -NoProfile -ExecutionPolicy Bypass -File vibelink-src/tools/prepare-images.ps1

# склеить в один HTML (из папки Chat-19)
multitool-node --skill websites site.cjs bundle vibelink-src/index.html vibelink.html

# статическая проверка экспорта
multitool-node --skill websites site.cjs check vibelink.html

# браузерная проверка с действиями
multitool-node --skill websites verify.cjs vibelink.html --actions vibelink-src/actions.json
```
