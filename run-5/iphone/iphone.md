### iphone-a-fix.json
Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1

| page | runs | ready ms | longest freeze ms | frozen in all ms | freezes | after ready: longest | after: in all | GL calls ms (link+status / draw / textures) |
|---|---|---|---|---|---|---|---|---|
| page.flag-catch | 3 | 40577 / 19742 / 20613 | **576** (3923 / 576 / 366) | **4413** | 31 | 131 | 422 | 871 / 45 / 164 |
| play.flag-catch | 3 | 18178 / 18352 / 19802 | **898** (898 / 398 / 1002) | **5126** | 25 | 100 | 246 | 1031 / 31 / 76 |
| page.squishy-closet | 3 | 6515 / 3759 / 4676 | **367** (1494 / 125 / 367) | **621** | 5 | 0 | 0 | 137 / 20 / 28 |
| play.squishy-closet | 3 | 1857 / 1765 / 1883 | **216** (216 / 216 / 256) | **566** | 4 | 72 | 134 | 331 / 27 / 75 |
| page.super-star-party | 3 | 10019 / 6392 / 5777 | **198** (667 / 198 / 173) | **1060** | 7 | 60 | 60 | 184 / 67 / 365 |
| play.super-star-party | 3 | 4351 / 4409 / 3946 | **282** (327 / 282 / 113) | **869** | 8 | 87 | 203 | 296 / 66 / 211 |

- page.flag-catch.1: events {"frame":5498,"playPageUp":6210,"ready":40577}; freezes at 1394+159, 1553+66, 3505+461, 4069+94, 6592+80, 6760+408, 7468+76, 7619+94, 7865+108, 7983+242, 8306+142, 8669+120, 9117+75, 9205+74, 10916+101, 11033+108, 11157+84, 11241+2930, 14183+192, 14375+127, 16501+83, 19523+85, 25196+77, 25886+426, 31684+3923, 35607+183, 35790+146, 35936+192, 36179+282, 36461+106, 36567+141, 36708+66, 36774+133, 36953+190, 37193+111, 37304+62, 37722+112, 37834+64, 37923+76, 38024+211, 38235+132, 38367+68, 38435+139, 38574+102, 39619+788, 40407+169, 41052+894; after: 42025+103, 42140+63, 42279+89, 43845+89, 44773+60
- play.flag-catch.1: events {"ready":18178}; freezes at 104+218, 599+326, 1204+104, 1353+89, 1596+83, 1805+73, 2583+119, 3874+62, 3936+88, 4024+171, 4289+122, 12392+236, 12876+95, 13479+99, 14019+411, 14652+407, 15121+99, 15396+539, 15935+129, 16077+631, 17026+898, 18051+127; after: 20268+74, 20709+100, 24189+74, 25519+69, 25588+77
- page.squishy-closet.1: events {"frame":2223,"playPageUp":2354,"ready":6515}; freezes at 2725+68, 2793+1494, 4795+118, 5769+64, 6071+241; after: 8518+63
- play.squishy-closet.1: events {"ready":1857}; freezes at 375+80, 455+216, 999+180, 1179+90; after: 3841+72, 10925+62
- page.super-star-party.1: events {"frame":2145,"playPageUp":2645,"ready":10019}; freezes at 274+148, 3182+174, 4197+69, 4597+84, 7265+667, 8167+61, 10180+123; after: 10797+60; marks ssp:bs:kit@3900+10, ssp:bs:decor-carnival@3910+86, ssp:bs:hub@3996+4, ssp:bs:spaces@4000+211, ssp:bs:lanes@4211+260, ssp:bs:lively@4471+96, ssp:bs:materials@4567
- play.super-star-party.1: events {"ready":4351}; freezes at 66+78, 454+183, 788+327, 1844+120, 2002+91, 3101+100, 3792+74, 4493+86; after: 5468+78, 6026+87, 7584+69, 7904+66, 9770+61, 9959+66; marks ssp:bs:kit@667+5, ssp:bs:decor-carnival@672+91, ssp:bs:hub@763+3, ssp:bs:spaces@766+428, ssp:bs:lanes@1194+223, ssp:bs:lively@1417+20, ssp:bs:materials@1437

### iphone-b-before.json
Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1

| page | runs | ready ms | longest freeze ms | frozen in all ms | freezes | after ready: longest | after: in all | GL calls ms (link+status / draw / textures) |
|---|---|---|---|---|---|---|---|---|
| page.flag-catch | 3 | 26882 / 23024 / 20505 | **19597** (21664 / 19597 / 16920) | **21783** | 4 | 924 | 5447 | 3180 / 16 / 6479 |
| play.flag-catch | 3 | 20278 / 22736 / 22022 | **21457** (19745 / 22353 / 21457) | **22002** | 2 | 880 | 5646 | 1264 / 14 / 4762 |
| page.squishy-closet | 3 | 2748 / 2508 / 2616 | **382** (382 / 586 / 351) | **620** | 2 | 74 | 74 | 218 / 29 / 28 |
| play.squishy-closet | 3 | 1268 / 1022 / 1151 | **651** (504 / 651 / 675) | **675** | 1 | 0 | 0 | 314 / 22 / 23 |
| page.super-star-party | 3 | 3380 / 2876 / 2871 | **616** (872 / 616 / 582) | **1460** | 4 | 97 | 143 | 798 / 63 / 144 |
| play.super-star-party | 3 | 2390 / 2143 / 2625 | **756** (760 / 756 / 721) | **1362** | 5 | 81 | 276 | 405 / 66 / 207 |

- page.flag-catch.1: events {"frame":2060,"playPageUp":2657,"ready":26882}; freezes at 349+95, 3823+21664, 25487+1251, 26783+98, 26938+168, 27106+1360; after: 28466+83, 28576+242, 28946+242, 29255+237, 29620+211, 29927+252, 30272+191, 30583+253, 30963+256, 31372+308, 31777+226, 32003+80, 32146+287, 32561+277, 32962+589, 33667+180, 33967+204, 34298+214, 35099+1115
- play.flag-catch.1: events {"ready":20278}; freezes at 77+60, 306+19745, 20051+66, 20294+61, 20355+447; after: 20892+67, 20959+275, 21323+193, 21633+261, 22037+246, 22384+196, 22678+161, 22948+164, 23234+222, 23597+170, 23907+224, 24227+218, 24601+251, 24953+283, 25383+250, 25761+203, 26083+332, 26836+185, 27151+881, 28613+586, 29326+133
- page.squishy-closet.1: events {"frame":1659,"playPageUp":1772,"ready":2748}; freezes at 2103+382, 2485+238; after: 9096+62
- play.squishy-closet.1: events {"ready":1268}; freezes at 269+504, 773+235; after: 2138+60
- page.super-star-party.1: events {"frame":1617,"playPageUp":1805,"ready":3380}; freezes at 1990+159, 2149+82, 2458+872, 3538+394; after: 5720+97; marks ssp:bs:kit@2463+3, ssp:bs:decor-carnival@2466+54, ssp:bs:hub@2520+3, ssp:bs:spaces@2523+59, ssp:bs:lanes@2582+58, ssp:bs:lively@2640+7, ssp:bs:materials@2647
- play.super-star-party.1: events {"ready":2390}; freezes at 197+165, 362+291, 653+760, 2321+71, 2513+75; after: 4129+84; marks ssp:bs:kit@379+12, ssp:bs:decor-carnival@391+54, ssp:bs:hub@445+1, ssp:bs:spaces@446+107, ssp:bs:lanes@553+74, ssp:bs:lively@627+10, ssp:bs:materials@637


