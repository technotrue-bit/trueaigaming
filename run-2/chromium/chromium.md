### chromium-base-names.json
Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36

| page | runs | ready ms | longest freeze ms | frozen in all ms | freezes | after ready: longest | after: in all | GL calls ms (link+status / draw / textures) |
|---|---|---|---|---|---|---|---|---|
| page.flag-catch | 1 | 68250 | **66463** (66463) | **66856** | 3 | 6253 | 9479 | 4329 / 20 / 12461 |
| play.flag-catch | 1 | 60021 | **59639** (59639) | **59947** | 3 | 5445 | 8688 | 8853 / 25 / 6653 |
| page.squishy-closet | 1 | 3840 | **1882** (1882) | **2639** | 6 | 252 | 708 | 297 / 29 / 38 |
| play.squishy-closet | 1 | 2025 | **1808** (1808) | **1808** | 1 | 357 | 933 | 184 / 26 / 65 |
| page.super-star-party | 1 | 3795 | **1620** (1620) | **2870** | 8 | 142 | 845 | 394 / 49 / 43 |
| play.super-star-party | 1 | 2169 | **1518** (1518) | **2833** | 6 | 226 | 1504 | 705 / 84 / 49 |

- page.flag-catch.1: events {"frame":1463,"playPageUp":1629,"ready":68250}; freezes at 87+127, 1761+66463, 68398+266; after: 68849+77, 68926+6253, 75180+98, 75307+995, 76404+903, 77429+1153
- play.flag-catch.1: events {"ready":60021}; freezes at 63+69, 282+59639, 60241+239; after: 60823+73, 60896+5445, 66341+70, 66465+910, 67506+907, 68510+161, 68671+1122
- page.squishy-closet.1: events {"frame":1369,"playPageUp":1511,"ready":3840}; freezes at 63+63, 1546+1882, 3428+412, 3840+122, 4022+100, 4121+60; after: 7563+217, 9189+170, 10723+252, 12874+69
- play.squishy-closet.1: events {"ready":2025}; freezes at 184+1808; after: 5514+357, 7049+144, 8736+146, 10239+286
- page.super-star-party.1: events {"frame":1359,"playPageUp":1530,"ready":3795}; freezes at 63+63, 1531+470, 2001+1620, 3621+173, 3794+106, 3900+238, 4137+93, 4230+107; after: 5487+74, 5892+82, 6299+73, 6657+142, 7050+69, 9498+63, 11785+87, 12882+61, 13013+105, 13152+89; marks ssp:bs:kit@2056+21, ssp:bs:decor-carnival@2077+144, ssp:bs:hub@2220+6, ssp:bs:spaces@2226+267, ssp:bs:lanes@2493+171, ssp:bs:lively@2665+41, ssp:bs:materials@2706
- play.super-star-party.1: events {"ready":2169}; freezes at 84+80, 195+317, 530+1518, 2048+206, 2254+139, 2393+573; after: 2966+87, 3854+104, 3968+101, 4114+98, 4312+99, 4446+77, 4522+82, 4627+88, 4823+105, 4971+72, 7326+75, 9575+226, 10561+81, 10792+141, 11087+68; marks ssp:bs:kit@563+20, ssp:bs:decor-carnival@583+144, ssp:bs:hub@727+6, ssp:bs:spaces@734+250, ssp:bs:lanes@984+143, ssp:bs:lively@1127+35, ssp:bs:materials@1162


