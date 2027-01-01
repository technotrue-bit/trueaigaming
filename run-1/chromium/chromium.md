### chromium-base-names.json
Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36

| page | runs | ready ms | longest freeze ms | frozen in all ms | freezes | after ready: longest | after: in all | GL calls ms (link+status / draw / textures) |
|---|---|---|---|---|---|---|---|---|
| page.flag-catch | 1 | 38247 | **36603** (36603) | **37252** | 4 | 3156 | 7513 | 2502 / 7 / 9150 |
| play.flag-catch | 1 | 36862 | **34947** (34947) | **37836** | 4 | 591 | 6682 | 4454 / 8 / 6713 |
| page.squishy-closet | 1 | 2596 | **1063** (1063) | **1362** | 3 | 158 | 461 | 113 / 74 / 14 |
| play.squishy-closet | 1 | 3877 | **2805** (2805) | **3742** | 2 | 143 | 313 | 170 / 84 / 20 |
| page.super-star-party | 1 | 2618 | **886** (886) | **1917** | 11 | 92 | 446 | 207 / 62 / 28 |
| play.super-star-party | 1 | 2320 | **1088** (1088) | **2779** | 8 | 93 | 240 | 221 / 74 / 27 |

- page.flag-catch.1: events {"frame":1451,"playPageUp":1584,"ready":38247}; freezes at 53+78, 1017+417, 1635+36603, 38500+154; after: 38901+3156, 42057+72, 42190+456, 42764+392, 43285+598, 44007+469, 44597+500, 45217+465, 45804+443, 46388+504, 47006+458
- play.flag-catch.1: events {"ready":36862}; freezes at 197+34947, 35145+1717, 36862+144, 37251+1028; after: 38395+481, 39004+416, 39545+510, 40176+521, 40811+586, 41515+530, 42160+520, 42795+503, 43417+499, 44033+472, 44621+591, 45333+514, 45977+539
- page.squishy-closet.1: events {"frame":1351,"playPageUp":1456,"ready":2596}; freezes at 1022+231, 1470+1063, 2598+68; after: 4753+123, 6260+95, 7828+85, 9317+158
- play.squishy-closet.1: events {"ready":3877}; freezes at 138+937, 1075+2805; after: 5323+98, 6862+72, 8384+143
- page.super-star-party.1: events {"frame":1339,"playPageUp":1647,"ready":2618}; freezes at 28+67, 1014+125, 1379+67, 1446+175, 1621+886, 2507+111, 2618+86, 2705+90, 2794+175, 2969+70, 3039+65; after: 4471+73, 4996+76, 8165+92, 8638+67, 9400+70, 9555+68; marks ssp:bs:kit@1666+13, ssp:bs:decor-carnival@1679+82, ssp:bs:hub@1761+3, ssp:bs:spaces@1764+163, ssp:bs:lanes@1927+88, ssp:bs:lively@2015+23, ssp:bs:materials@2037
- play.super-star-party.1: events {"ready":2320}; freezes at 62+62, 124+233, 358+880, 1238+1088, 2325+192, 2517+69, 2631+77, 2708+178; after: 6393+71, 9440+93, 9730+76; marks ssp:bs:kit@393+12, ssp:bs:decor-carnival@405+82, ssp:bs:hub@487+3, ssp:bs:spaces@490+143, ssp:bs:lanes@633+80, ssp:bs:lively@714+23, ssp:bs:materials@736


