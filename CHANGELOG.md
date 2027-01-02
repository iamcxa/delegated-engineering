# Changelog

## [0.22.0](https://github.com/iamcxa/delegated-engineering/compare/v0.21.0...v0.22.0) (2027-01-02)


### Features

* **dev:** print stage rules on entry ([#475](https://github.com/iamcxa/delegated-engineering/issues/475)) ([d82c8eb](https://github.com/iamcxa/delegated-engineering/commit/d82c8ebe5f9cc404c205b529cbf509f4772cdb5e))
* **hooks:** ask for the stage rules again after a compaction ([#478](https://github.com/iamcxa/delegated-engineering/issues/478)) ([c49b590](https://github.com/iamcxa/delegated-engineering/commit/c49b5908cc4acb19d6d460d6eb352b32eb0e05cf))
* **temp:** list open de browser folders in the scratch registry ([#470](https://github.com/iamcxa/delegated-engineering/issues/470)) ([d106fc1](https://github.com/iamcxa/delegated-engineering/commit/d106fc140163742cb388d68fc7fdbdc02aaddb09))


### Bug Fixes

* **installer:** scope codex plugin lists to one marketplace ([#476](https://github.com/iamcxa/delegated-engineering/issues/476)) ([5138fcd](https://github.com/iamcxa/delegated-engineering/commit/5138fcdc8e48aa2aca16ce2bcdba38850626ec4a))
* **version:** scope Codex plugin lookup to its marketplace ([#471](https://github.com/iamcxa/delegated-engineering/issues/471)) ([645f9dd](https://github.com/iamcxa/delegated-engineering/commit/645f9ddc055359ea92d1f2111f4d6e73b0a8f6f0))


### Performance Improvements

* **cli:** load commands on demand ([#474](https://github.com/iamcxa/delegated-engineering/issues/474)) ([e5ce3b3](https://github.com/iamcxa/delegated-engineering/commit/e5ce3b3fe97b7fc665e5c9c5bd769414d2a6eeca))

## [0.21.0](https://github.com/iamcxa/delegated-engineering/compare/v0.20.0...v0.21.0) (2027-01-01)


### Features

* **temp:** remove recorded scratch folders once their maker is done ([#455](https://github.com/iamcxa/delegated-engineering/issues/455)) ([5a9494a](https://github.com/iamcxa/delegated-engineering/commit/5a9494a23e4aa4e5539155b3b2c959e27d5a4308))


### Bug Fixes

* **browser:** clean up detached test browsers on linux ([#462](https://github.com/iamcxa/delegated-engineering/issues/462)) ([036e74d](https://github.com/iamcxa/delegated-engineering/commit/036e74d0895654ad147cef11def0899f21437a92))
* **browser:** reap exited descendants while linux runs ([#467](https://github.com/iamcxa/delegated-engineering/issues/467)) ([3a14bc5](https://github.com/iamcxa/delegated-engineering/commit/3a14bc5173dc6e7e27b3fd752e5b0a01d7f7f7da))
* **code:** recognize mypy marks and plain ci commands ([#469](https://github.com/iamcxa/delegated-engineering/issues/469)) ([9f3941d](https://github.com/iamcxa/delegated-engineering/commit/9f3941d076a5431b4aefb7b3db3d211e846bf20f))

## [0.20.0](https://github.com/iamcxa/delegated-engineering/compare/v0.19.0...v0.20.0) (2026-12-31)


### Features

* **browser:** close idle test browsers and notify callers ([#450](https://github.com/iamcxa/delegated-engineering/issues/450)) ([ea89352](https://github.com/iamcxa/delegated-engineering/commit/ea89352921df2a7c829becb108ec235fe8d88af1))
* **design:** a design round opens its browsers with de browser ([#459](https://github.com/iamcxa/delegated-engineering/issues/459)) ([b518726](https://github.com/iamcxa/delegated-engineering/commit/b518726eb4c0aaf28a69c0a528bc57ef8cb9b9c0))
* **product-map:** remove the two old journey skills ([#465](https://github.com/iamcxa/delegated-engineering/issues/465)) ([4081780](https://github.com/iamcxa/delegated-engineering/commit/4081780aa76a7b680f8b4dd6e2b153bfd2b04844))


### Bug Fixes

* **code:** honor project biome and scan copies in program files ([#464](https://github.com/iamcxa/delegated-engineering/issues/464)) ([bf28b64](https://github.com/iamcxa/delegated-engineering/commit/bf28b644d8241ae7791d6dfe75e25256489e80ca))
* **eval:** score finds agents in Paseo's database ([#463](https://github.com/iamcxa/delegated-engineering/issues/463)) ([c4b46de](https://github.com/iamcxa/delegated-engineering/commit/c4b46de20ea8f2d35fe2af1fe5db389c8499f2f7))
* **product-map:** the list checks launch a test browser, not installed Chrome ([#458](https://github.com/iamcxa/delegated-engineering/issues/458)) ([d1a4d9e](https://github.com/iamcxa/delegated-engineering/commit/d1a4d9ecddf9b4001a29571959f03132c1d71855))

## [0.19.0](https://github.com/iamcxa/delegated-engineering/compare/v0.18.0...v0.19.0) (2026-12-30)


### Features

* **code:** block newly introduced code faults ([#428](https://github.com/iamcxa/delegated-engineering/issues/428)) ([6c3bbe6](https://github.com/iamcxa/delegated-engineering/commit/6c3bbe605a0079ceb7584793812a1de3225cc534))
* **code:** refuse new unused Python program code ([#441](https://github.com/iamcxa/delegated-engineering/issues/441)) ([9702078](https://github.com/iamcxa/delegated-engineering/commit/97020781c0cc7e69235b768ee466167f0f03bbd3))
* **design:** make the drawing skill replaceable ([#447](https://github.com/iamcxa/delegated-engineering/issues/447)) ([d18137a](https://github.com/iamcxa/delegated-engineering/commit/d18137ae31c02555fe1093b72bba1d0cdc1cb3db))
* **paseo-plugin:** he has an agent ask him, takes things away and puts them back ([#436](https://github.com/iamcxa/delegated-engineering/issues/436)) ([c3f461a](https://github.com/iamcxa/delegated-engineering/commit/c3f461a349bc2b5d4183c93d75c19fb7dc38977c))
* **paseo-plugin:** the first page of Bridge says what waits, where the work stands and what happened ([#434](https://github.com/iamcxa/delegated-engineering/issues/434)) ([d533267](https://github.com/iamcxa/delegated-engineering/commit/d53326746c90650aaf46ff21aa2ac537226f2841))
* **paseo-plugin:** what waits for him stands over the message box, and an agent that cannot go on says so ([#437](https://github.com/iamcxa/delegated-engineering/issues/437)) ([a91cab3](https://github.com/iamcxa/delegated-engineering/commit/a91cab3a147785654990633e8fb7cd14ddb9a7e4))
* **product-map:** a question from the board and its answer are kept, and Bridge shows them ([#435](https://github.com/iamcxa/delegated-engineering/issues/435)) ([1ae6e20](https://github.com/iamcxa/delegated-engineering/commit/1ae6e20a841d2cb039818579166793906930c9e2))
* **product-map:** the answer to a question from the board shows on the board ([#438](https://github.com/iamcxa/delegated-engineering/issues/438)) ([882b81a](https://github.com/iamcxa/delegated-engineering/commit/882b81a3f1b7efc04c490801a03ad252fc8c4d0e))
* **release:** add release principles ([#444](https://github.com/iamcxa/delegated-engineering/issues/444)) ([140fff2](https://github.com/iamcxa/delegated-engineering/commit/140fff291e3725ab5d316a0d486287108a7e88cc))


### Bug Fixes

* **product-map:** a tap on a card's link does what it says ([#442](https://github.com/iamcxa/delegated-engineering/issues/442)) ([ecde636](https://github.com/iamcxa/delegated-engineering/commit/ecde636c0a0f4791640a38c2acad22181b756957))
* **progress:** a card changes only the ticket that is about it ([#452](https://github.com/iamcxa/delegated-engineering/issues/452)) ([163b369](https://github.com/iamcxa/delegated-engineering/commit/163b369b4c43e49f69a3937799cc1f4fc571b44f))

## [0.18.0](https://github.com/iamcxa/delegated-engineering/compare/v0.17.0...v0.18.0) (2026-12-30)


### Features

* **design:** an icon stands with its word ([#421](https://github.com/iamcxa/delegated-engineering/issues/421)) ([5ba9a28](https://github.com/iamcxa/delegated-engineering/commit/5ba9a28904984d25ed4a96a30f23c86b7572156c))
* **design:** an icon that a new reader misses shows its word ([#417](https://github.com/iamcxa/delegated-engineering/issues/417)) ([092dc68](https://github.com/iamcxa/delegated-engineering/commit/092dc68080bcc317e86f9ee7640233924214f5f1))
* **fleet:** progress says who did a thing and what a step needs ([#432](https://github.com/iamcxa/delegated-engineering/issues/432)) ([a88e686](https://github.com/iamcxa/delegated-engineering/commit/a88e686749f046d794bfb209f3eb49472580685f))
* install.sh installs for Claude Code, Codex, or both ([#423](https://github.com/iamcxa/delegated-engineering/issues/423)) ([406fa16](https://github.com/iamcxa/delegated-engineering/commit/406fa160e3817a6c85b302ef9ba4667fe66256a6))
* **paseo-plugin:** pictures open large, actions are icons, and each block opens its step ([#419](https://github.com/iamcxa/delegated-engineering/issues/419)) ([8ceeb3c](https://github.com/iamcxa/delegated-engineering/commit/8ceeb3c7bfbfcb066f015f9af81e88e5772cbe6b))
* **paseo-plugin:** the DE panel is called Bridge, with its course, equal headings and numbered talks ([#427](https://github.com/iamcxa/delegated-engineering/issues/427)) ([2f7bbbf](https://github.com/iamcxa/delegated-engineering/commit/2f7bbbf805bd1838b0ea0b713be1ed5fd261ca14))
* **product-map:** add a goal or a bet on the whiteboard, and take a card away again ([#420](https://github.com/iamcxa/delegated-engineering/issues/420)) ([fd21671](https://github.com/iamcxa/delegated-engineering/commit/fd21671058189acfeff4e28a7c97ca34f6aea764))
* **product-map:** an agent can ask what is selected on the open page ([#425](https://github.com/iamcxa/delegated-engineering/issues/425)) ([a0c40ba](https://github.com/iamcxa/delegated-engineering/commit/a0c40ba0ab3fc002e687c75c008ad5a1c319021d))
* **product-map:** ask about a card on the board ([#429](https://github.com/iamcxa/delegated-engineering/issues/429)) ([419b0ec](https://github.com/iamcxa/delegated-engineering/commit/419b0ec34d60302b213e688129b7832853ee5e40))
* **product-map:** blueprint walk finds the steps a plan forgot ([#422](https://github.com/iamcxa/delegated-engineering/issues/422)) ([8be1ed3](https://github.com/iamcxa/delegated-engineering/commit/8be1ed34fda7f0d3cd1c112c501e5f9a7df30f0e))


### Bug Fixes

* a question he writes back on stays among those that wait for him ([#424](https://github.com/iamcxa/delegated-engineering/issues/424)) ([f53254b](https://github.com/iamcxa/delegated-engineering/commit/f53254bc57d0e8e5d248aba5a2d28e0a00f2dcb7))
* install.sh names a missing tool, retries Codex's clone timeout once, and says what to do next ([#426](https://github.com/iamcxa/delegated-engineering/issues/426)) ([92c7dc6](https://github.com/iamcxa/delegated-engineering/commit/92c7dc6297969d834c91d4e468546df536633dfa))
* **paseo-plugin:** the panel is called Bridge in Chinese too ([#433](https://github.com/iamcxa/delegated-engineering/issues/433)) ([df122ec](https://github.com/iamcxa/delegated-engineering/commit/df122ec7f83412c2605630e5f6ecd7cd9b48707e))
* **product-map:** blueprint names a sandbox that blocks the connection ([#430](https://github.com/iamcxa/delegated-engineering/issues/430)) ([f70bbba](https://github.com/iamcxa/delegated-engineering/commit/f70bbba8ec5053c2c60829784c3c36673eeadb2f))

## [0.17.0](https://github.com/iamcxa/delegated-engineering/compare/v0.16.0...v0.17.0) (2026-12-28)


### Features

* **paseo-plugin:** the DE panel starts with what waits for the Captain and goes on by itself ([#416](https://github.com/iamcxa/delegated-engineering/issues/416)) ([4b09284](https://github.com/iamcxa/delegated-engineering/commit/4b092845a14b5a86be0c87bef11d0fa4729b9788))
* **product-map:** a timeline that shows the goals, bets and ideas of the map ([#414](https://github.com/iamcxa/delegated-engineering/issues/414)) ([6c53eab](https://github.com/iamcxa/delegated-engineering/commit/6c53eab9a5afbb62067f1abe48d0744fb002591c))
* **product-map:** record goals, bets, ideas and trades in the map file ([#413](https://github.com/iamcxa/delegated-engineering/issues/413)) ([773608d](https://github.com/iamcxa/delegated-engineering/commit/773608dd1cd56b56737eb24c65ec3787c1c3a8bd))
* **product-map:** the whiteboard shows a goal, its bets and one bet's pieces together ([#415](https://github.com/iamcxa/delegated-engineering/issues/415)) ([8d41d13](https://github.com/iamcxa/delegated-engineering/commit/8d41d137726df4a2e11175a5b98fd32a16a827fb))
* remove four automatic checks ([#411](https://github.com/iamcxa/delegated-engineering/issues/411)) ([0ccdad0](https://github.com/iamcxa/delegated-engineering/commit/0ccdad01565e6a5cffe05e7e28a049d1f800ff03))


### Bug Fixes

* **flow:** the editor package's types list the comment refusal ([#410](https://github.com/iamcxa/delegated-engineering/issues/410)) ([17316c3](https://github.com/iamcxa/delegated-engineering/commit/17316c331a9698bc013749e5a8ca06a4210b331e))
* **paseo-plugin:** show a question's own number wherever the DE panel shows it ([#409](https://github.com/iamcxa/delegated-engineering/issues/409)) ([9f8f3e3](https://github.com/iamcxa/delegated-engineering/commit/9f8f3e3bcd2fb1f2b2af55345330ebf5b5996623))

## [0.16.0](https://github.com/iamcxa/delegated-engineering/compare/v0.15.0...v0.16.0) (2026-12-27)


### Features

* **design:** two clean readers check the first picture, and look finds Playwright's browser ([#402](https://github.com/iamcxa/delegated-engineering/issues/402)) ([08b89e7](https://github.com/iamcxa/delegated-engineering/commit/08b89e77458f8cebeb471fe997a53330492f6849))
* **fleet:** print where the work stands and what was asked ([#404](https://github.com/iamcxa/delegated-engineering/issues/404)) ([3232393](https://github.com/iamcxa/delegated-engineering/commit/32323937a21c8b8c71d98e80874916ce2a27a79d))
* **paseo-plugin:** a DE panel shows how far the work of a project is ([#405](https://github.com/iamcxa/delegated-engineering/issues/405)) ([da9b0a9](https://github.com/iamcxa/delegated-engineering/commit/da9b0a996625218c9f5f323ce9daaf4ab5a64c16))
* **paseo-plugin:** answer a waiting question in the DE panel ([#406](https://github.com/iamcxa/delegated-engineering/issues/406)) ([e52551e](https://github.com/iamcxa/delegated-engineering/commit/e52551ebb839600a6dfc684af00072f02968c777))
* **paseo-plugin:** show what runs and what is stuck in the DE panel ([#408](https://github.com/iamcxa/delegated-engineering/issues/408)) ([d978107](https://github.com/iamcxa/delegated-engineering/commit/d978107f2113fc937644fe9848311086b83ca908))
* **paseo-plugin:** show what was asked in the DE panel, and ask further ([#407](https://github.com/iamcxa/delegated-engineering/issues/407)) ([e679e7b](https://github.com/iamcxa/delegated-engineering/commit/e679e7ba873e9e42d63b39f8488fb5b95b37b9bf))

## [0.15.0](https://github.com/iamcxa/delegated-engineering/compare/v0.14.0...v0.15.0) (2026-12-26)


### Features

* **design:** draw one person finishing one task first, in three commands ([#401](https://github.com/iamcxa/delegated-engineering/issues/401)) ([0829c37](https://github.com/iamcxa/delegated-engineering/commit/0829c379cb7bcfab0762b9809eae7e78487ecaa9))
* **flow:** commands write every field of a workflow page ([#398](https://github.com/iamcxa/delegated-engineering/issues/398)) ([904a1cf](https://github.com/iamcxa/delegated-engineering/commit/904a1cf65c94895052a6dcda0203170d38b2869c))


### Bug Fixes

* **hooks:** a command that changed no card no longer waits ([#399](https://github.com/iamcxa/delegated-engineering/issues/399)) ([0dae788](https://github.com/iamcxa/delegated-engineering/commit/0dae788d4d8a560e099600cf7edfd0e769a37bb6))

## [0.14.0](https://github.com/iamcxa/delegated-engineering/compare/v0.13.0...v0.14.0) (2026-12-25)


### Features

* **flow:** carry GitHub Actions-style keys on every workflow page ([#395](https://github.com/iamcxa/delegated-engineering/issues/395)) ([a68fa8e](https://github.com/iamcxa/delegated-engineering/commit/a68fa8e387533c61e4a93c4e42ee9da7659b20b0))
* **learn:** settle waiting proposals in one unattended run ([#389](https://github.com/iamcxa/delegated-engineering/issues/389)) ([62bfc46](https://github.com/iamcxa/delegated-engineering/commit/62bfc46633159da11a81a0d6f9cee67fcfadf97e))


### Bug Fixes

* **flow:** io and openers write both forms of a page ([#396](https://github.com/iamcxa/delegated-engineering/issues/396)) ([be6faab](https://github.com/iamcxa/delegated-engineering/commit/be6faab2307d09f2993dab01fe599d61b6d57058))
* **learn:** apply an approval only to the proposal text that was asked about ([#393](https://github.com/iamcxa/delegated-engineering/issues/393)) ([a00300d](https://github.com/iamcxa/delegated-engineering/commit/a00300d83c3ef656a81ff37aadb934809a3227eb))
* **watcher:** find an owner who works in a linked worktree ([#397](https://github.com/iamcxa/delegated-engineering/issues/397)) ([01beacf](https://github.com/iamcxa/delegated-engineering/commit/01beacf1a959207cfb017308a59a2e9456aa8e0d))

## [0.13.0](https://github.com/iamcxa/delegated-engineering/compare/v0.12.0...v0.13.0) (2026-12-24)


### Features

* **design:** check what stands out first before a picture is shown ([#386](https://github.com/iamcxa/delegated-engineering/issues/386)) ([4f0702d](https://github.com/iamcxa/delegated-engineering/commit/4f0702d1ea8755b2e2109ab3dce4296a3ecd7346))
* **flow:** edit and connect project workflows in Paseo ([#384](https://github.com/iamcxa/delegated-engineering/issues/384)) ([b117ca4](https://github.com/iamcxa/delegated-engineering/commit/b117ca4b925bbab308abf3b463ac13621ed5caaf))
* **workflow-core:** package the workflow editor for npm ([#388](https://github.com/iamcxa/delegated-engineering/issues/388)) ([688180f](https://github.com/iamcxa/delegated-engineering/commit/688180ff1a815dbf701a5db4d4d2a070042fdd27))


### Bug Fixes

* **plan:** surface omissions and signing consequences ([#365](https://github.com/iamcxa/delegated-engineering/issues/365)) ([cb77df0](https://github.com/iamcxa/delegated-engineering/commit/cb77df084e47bdf55aae8598c6f5b36cd431b61b))

## [0.12.0](https://github.com/iamcxa/delegated-engineering/compare/v0.11.0...v0.12.0) (2026-12-23)


### Features

* **design-align:** a component has one IA for every place, role and state ([#382](https://github.com/iamcxa/delegated-engineering/issues/382)) ([e0f5cfd](https://github.com/iamcxa/delegated-engineering/commit/e0f5cfdb359eb77143e72211e9867acf03521102))
* **dispatch:** first officers prefer Claude, Sonnet by default ([#380](https://github.com/iamcxa/delegated-engineering/issues/380)) ([5ac9719](https://github.com/iamcxa/delegated-engineering/commit/5ac9719047694e35299a44873b5329303ed0c398))
* **flow:** write every workflow edit through one shared writer ([#378](https://github.com/iamcxa/delegated-engineering/issues/378)) ([4a7b172](https://github.com/iamcxa/delegated-engineering/commit/4a7b172d8e9e564b88af4ba2ba0f8a4c2f336a28))

## [0.11.0](https://github.com/iamcxa/delegated-engineering/compare/v0.10.0...v0.11.0) (2026-12-22)


### Features

* **close:** apply task practice and update linked slice states ([#375](https://github.com/iamcxa/delegated-engineering/issues/375)) ([3e9c05a](https://github.com/iamcxa/delegated-engineering/commit/3e9c05a29adf6bc111542c0d3b79187f078997f3))
* **dispatch:** update Claude seats to 5.6 ([#370](https://github.com/iamcxa/delegated-engineering/issues/370)) ([453d225](https://github.com/iamcxa/delegated-engineering/commit/453d2253360618c978d7ffae20d280a2dd88f3a5))
* **flow:** share the workflow graph and step sheet ([#374](https://github.com/iamcxa/delegated-engineering/issues/374)) ([c3b1e44](https://github.com/iamcxa/delegated-engineering/commit/c3b1e4441c98e5d9f98ac19e8a3aa4ea9e9c84b4))
* **practice:** learn project corrections during conversation ([#373](https://github.com/iamcxa/delegated-engineering/issues/373)) ([e270c91](https://github.com/iamcxa/delegated-engineering/commit/e270c916a0490d61c585312fdc4c2717542ebba3))

## [0.10.0](https://github.com/iamcxa/delegated-engineering/compare/v0.9.0...v0.10.0) (2026-12-15)


### Features

* **anchor:** add the anchor extension and its close proof ([#362](https://github.com/iamcxa/delegated-engineering/issues/362)) ([9b8c9b3](https://github.com/iamcxa/delegated-engineering/commit/9b8c9b387356ca1402f6a237a54e63989b0f48c1))

## [0.9.0](https://github.com/iamcxa/delegated-engineering/compare/v0.8.0...v0.9.0) (2026-12-15)


### Features

* **blueprint-plugin:** add the paseo panes that read a card record ([#337](https://github.com/iamcxa/delegated-engineering/issues/337)) ([6b9ca47](https://github.com/iamcxa/delegated-engineering/commit/6b9ca474e093905f3de58956729e66be5eb5e32b))
* **blueprint:** add card commands that record work in Progress ([#319](https://github.com/iamcxa/delegated-engineering/issues/319)) ([d2af5c1](https://github.com/iamcxa/delegated-engineering/commit/d2af5c11033b12d8681ca65b296b42d3806dcbcd))
* de fleet status reads the fleet with the stopped verdict the tick uses ([#299](https://github.com/iamcxa/delegated-engineering/issues/299)) ([25b023b](https://github.com/iamcxa/delegated-engineering/commit/25b023b20c2fa79e81619aa27124ac20f46f159e))
* **design:** check a product's ia index against its boards ([#284](https://github.com/iamcxa/delegated-engineering/issues/284)) ([9d731c4](https://github.com/iamcxa/delegated-engineering/commit/9d731c4a6c39750c6ad8778c62dfc398ce245ab5))
* **dev:** reopen a task closed while its handoff is still owed ([#304](https://github.com/iamcxa/delegated-engineering/issues/304)) ([3e2e184](https://github.com/iamcxa/delegated-engineering/commit/3e2e184e02327b4074115a13b75249b14ebf460b))
* **dispatch:** label worker seats with task and stage ([#322](https://github.com/iamcxa/delegated-engineering/issues/322)) ([573a3c8](https://github.com/iamcxa/delegated-engineering/commit/573a3c8785832b562ab2ef78fc46445491cabf46))
* **dispatch:** select models from cost lines ([#360](https://github.com/iamcxa/delegated-engineering/issues/360)) ([6338e31](https://github.com/iamcxa/delegated-engineering/commit/6338e31c15c5087c2f281cc36b30232a527cec61))
* **eval:** check harbor case on the host ([#323](https://github.com/iamcxa/delegated-engineering/issues/323)) ([bf40c7b](https://github.com/iamcxa/delegated-engineering/commit/bf40c7b16218e3497fa498f8eda4722243354edd))
* **eval:** launch isolated evaluation arms ([#343](https://github.com/iamcxa/delegated-engineering/issues/343)) ([bc8c44f](https://github.com/iamcxa/delegated-engineering/commit/bc8c44fd59a3506e1bf2b5270401d11fb16e2688))
* **eval:** score and show run results ([#333](https://github.com/iamcxa/delegated-engineering/issues/333)) ([c60e562](https://github.com/iamcxa/delegated-engineering/commit/c60e562df2b737f8d976c07d5a299f4bb477286b))
* **flow:** add on-limit rethink to check direction after two rounds ([#312](https://github.com/iamcxa/delegated-engineering/issues/312)) ([8e177cf](https://github.com/iamcxa/delegated-engineering/commit/8e177cf55453d6f4846848d16893337869d67581))
* **flow:** tell a stage worker its results and where each goes ([#313](https://github.com/iamcxa/delegated-engineering/issues/313)) ([386dc16](https://github.com/iamcxa/delegated-engineering/commit/386dc1635e31b2cb7dba4079cd1e523612a03408))
* **hooks:** print PROTOCOL.md after a compaction on Claude Code ([#295](https://github.com/iamcxa/delegated-engineering/issues/295)) ([6591ecd](https://github.com/iamcxa/delegated-engineering/commit/6591ecd55277d478f9c7fa1fdfad114ce6be6db6))
* **install:** edge installs an hourly update timer; stable removes it ([#350](https://github.com/iamcxa/delegated-engineering/issues/350)) ([ab7743d](https://github.com/iamcxa/delegated-engineering/commit/ab7743d12099f556d832b9732250e952eb5ceb07))
* **paseo-plugin:** draw the workflow editor as a canvas with one save ([#301](https://github.com/iamcxa/delegated-engineering/issues/301)) ([cfceec4](https://github.com/iamcxa/delegated-engineering/commit/cfceec430a97a108eb8eb2c83a772f9f795a3caa))
* **paseo-plugin:** fleet tabs show what de fleet status prints ([#307](https://github.com/iamcxa/delegated-engineering/issues/307)) ([482a514](https://github.com/iamcxa/delegated-engineering/commit/482a5141db9d5deacc052a5608ce0bb67e1328cd))
* **scope:** refuse a task card that did not read past failures ([#339](https://github.com/iamcxa/delegated-engineering/issues/339)) ([2454b99](https://github.com/iamcxa/delegated-engineering/commit/2454b99f45abdacc70ddd5f905bac033d2d20aa9))
* **watcher:** dispatch ledger reads Paseo task and stage labels first ([#321](https://github.com/iamcxa/delegated-engineering/issues/321)) ([051f3ed](https://github.com/iamcxa/delegated-engineering/commit/051f3edc0b6eb588a94acafb9b5ea54ce9bd9c96))


### Bug Fixes

* **flow:** match review fields to the page, drop the loop clause rule ([#305](https://github.com/iamcxa/delegated-engineering/issues/305)) ([0059bfc](https://github.com/iamcxa/delegated-engineering/commit/0059bfca84a11b17782e176b73facc34e6abb585))
* **install:** edge channel turns on Claude Code auto-update ([#338](https://github.com/iamcxa/delegated-engineering/issues/338)) ([7fc2ab6](https://github.com/iamcxa/delegated-engineering/commit/7fc2ab612abbcb001a542725f3a1c534705d11c7))

## [0.8.0](https://github.com/iamcxa/delegated-engineering/compare/v0.7.0...v0.8.0) (2026-12-13)


### Features

* **blueprint:** edit --state sets a leaf card state from the CLI ([#214](https://github.com/iamcxa/delegated-engineering/issues/214)) ([999df65](https://github.com/iamcxa/delegated-engineering/commit/999df6570c217853470d110a53b61bfade38d874))
* **blueprint:** list mode with confirm queue and prerequisite chain ([#249](https://github.com/iamcxa/delegated-engineering/issues/249)) ([3c20495](https://github.com/iamcxa/delegated-engineering/commit/3c2049518c3f291e9eba8672811de040f11d15a7))
* de blueprint sync, check blueprint and setup blueprint; old map names run one release ([#290](https://github.com/iamcxa/delegated-engineering/issues/290)) ([71786cd](https://github.com/iamcxa/delegated-engineering/commit/71786cd8512fc3a29421f0f94a11a96afcfc4877))
* de setup map is now de setup blueprint, and the behaviour job links a card and syncs twice on a fresh project ([#283](https://github.com/iamcxa/delegated-engineering/issues/283)) ([b62d085](https://github.com/iamcxa/delegated-engineering/commit/b62d085b97eda2a95f1601b5b9bfcd24dd868bec))
* de stops map commands when the map packages are missing, and de setup map installs them ([#273](https://github.com/iamcxa/delegated-engineering/issues/273)) ([8fb0990](https://github.com/iamcxa/delegated-engineering/commit/8fb0990a7c755e508b4e99c05577ce0ea1aa5d59))
* **dispatch:** lower model cost by project ([#259](https://github.com/iamcxa/delegated-engineering/issues/259)) ([248b946](https://github.com/iamcxa/delegated-engineering/commit/248b946548d64260d6f375676eb02a737cf26548))
* **flow:** add workflow input, output and hand-off fields ([#269](https://github.com/iamcxa/delegated-engineering/issues/269)) ([b7a0c8f](https://github.com/iamcxa/delegated-engineering/commit/b7a0c8f5b91bfd8385437d473600ba35dee78b29))
* **flow:** de flow add, stage add, loop and check edit a workflow page in place ([#209](https://github.com/iamcxa/delegated-engineering/issues/209)) ([59b3fc0](https://github.com/iamcxa/delegated-engineering/commit/59b3fc0f9a6a965c86110129df28baff06e7ec9e))
* **flow:** de flow show prints a project's workflows as text and as data ([#204](https://github.com/iamcxa/delegated-engineering/issues/204)) ([6094b85](https://github.com/iamcxa/delegated-engineering/commit/6094b85c8b84bb0b011aa9395ed9249c5acc9b40))
* **flow:** save workflow drafts ([#281](https://github.com/iamcxa/delegated-engineering/issues/281)) ([579c4c7](https://github.com/iamcxa/delegated-engineering/commit/579c4c7ed0c53dfaa06c9b6f119bcdf9c6afc7db))
* **flow:** the five workflow pages declare their input, output and hand-offs ([#285](https://github.com/iamcxa/delegated-engineering/issues/285)) ([14e9ab1](https://github.com/iamcxa/delegated-engineering/commit/14e9ab1b56dbb2435327083222716c41c48304df))
* hold a design folder over 1 MB until the index says why ([#286](https://github.com/iamcxa/delegated-engineering/issues/286)) ([a0e5533](https://github.com/iamcxa/delegated-engineering/commit/a0e553384f6f6b84ebdff6ddb193c59c497cdd66))
* **learn:** a change in an adopting project lands in its own files or upstream ([#215](https://github.com/iamcxa/delegated-engineering/issues/215)) ([f68ba13](https://github.com/iamcxa/delegated-engineering/commit/f68ba132c4496aa6b794a53322914239b5bc24ec))
* **learn:** run a by-hand debrief that leads with what worked ([#251](https://github.com/iamcxa/delegated-engineering/issues/251)) ([6459602](https://github.com/iamcxa/delegated-engineering/commit/64596025d7924ef6e19d1a9c52a3be79a5cff0bd))
* **map:** de map sync reconciles Blueprint card states from task records ([#222](https://github.com/iamcxa/delegated-engineering/issues/222)) ([8017aca](https://github.com/iamcxa/delegated-engineering/commit/8017acae0c755437913e191f2740b9437de38ccf))
* **merge:** de merge refuses a head that is behind its base ([#213](https://github.com/iamcxa/delegated-engineering/issues/213)) ([e2de0ae](https://github.com/iamcxa/delegated-engineering/commit/e2de0ae6ed5688c0a081ceb2ec2a56c305f1d1da))
* **paseo-plugin:** show a fleet ledger of closed cards in its own tab ([#260](https://github.com/iamcxa/delegated-engineering/issues/260)) ([c09633c](https://github.com/iamcxa/delegated-engineering/commit/c09633ce504880149fe9af9a37b0a583024d19bc))
* **paseo-plugin:** workflow editor panel runs one de flow command per action ([#226](https://github.com/iamcxa/delegated-engineering/issues/226)) ([48a743b](https://github.com/iamcxa/delegated-engineering/commit/48a743b27698ea07205bfecbea915bceb02071ad))
* plan marks the tasks that hand him the result; de check handoff ([#185](https://github.com/iamcxa/delegated-engineering/issues/185)) ([d8fc3db](https://github.com/iamcxa/delegated-engineering/commit/d8fc3db300c9289d871c8e4aead7fb2aab4a8e35))
* **product-map:** a trackpad pinch on 全圖 zooms the drawing, not the page ([#205](https://github.com/iamcxa/delegated-engineering/issues/205)) ([7e2e107](https://github.com/iamcxa/delegated-engineering/commit/7e2e1075f05d1ccdf3d223b64abe4d75dbab573d))
* **product-map:** raise the page limit from 200 to 500 ([#236](https://github.com/iamcxa/delegated-engineering/issues/236)) ([4e930c7](https://github.com/iamcxa/delegated-engineering/commit/4e930c7cd1303428d65798c13ec604b0ec02aaa6))
* **release:** publish stable and edge channels ([#272](https://github.com/iamcxa/delegated-engineering/issues/272)) ([9fc8977](https://github.com/iamcxa/delegated-engineering/commit/9fc8977aafd51cbf803a9dc39e94a1ee562c2e16))
* session start rewrites stale workflow pages and says when the plugin is behind ([#206](https://github.com/iamcxa/delegated-engineering/issues/206)) ([5f2cc74](https://github.com/iamcxa/delegated-engineering/commit/5f2cc74b37aa13bb7387f5538d90551954ddff2d))
* **verify:** measure the built screen against its design boards ([#261](https://github.com/iamcxa/delegated-engineering/issues/261)) ([41b709a](https://github.com/iamcxa/delegated-engineering/commit/41b709a8394653b95519881055c98de5b852b797))
* **watcher:** metrics run writes a dispatch ledger ([#189](https://github.com/iamcxa/delegated-engineering/issues/189)) ([b78faf6](https://github.com/iamcxa/delegated-engineering/commit/b78faf62c0014f3347561b9465bc35d7f8a8a691))
* **watcher:** task metrics carry review rounds, cost, token use rate and coverage ([#195](https://github.com/iamcxa/delegated-engineering/issues/195)) ([7f5c3ba](https://github.com/iamcxa/delegated-engineering/commit/7f5c3bad4f3082bd1b1369a8f501d0eb121acebb))


### Bug Fixes

* **council:** dispatch seats in auto mode ([#274](https://github.com/iamcxa/delegated-engineering/issues/274)) ([427137b](https://github.com/iamcxa/delegated-engineering/commit/427137b3422ea35e72eddd15c1519a3fc8af3017))
* **dispatch:** print mode auto for every family ([#239](https://github.com/iamcxa/delegated-engineering/issues/239)) ([17570af](https://github.com/iamcxa/delegated-engineering/commit/17570aff022a83e68edf370cddd8233d44f8374a))
* **dispatch:** resolve model and reasoning from the model table ([#255](https://github.com/iamcxa/delegated-engineering/issues/255)) ([dfed383](https://github.com/iamcxa/delegated-engineering/commit/dfed3830ce4ebeb804653ae55690d8a15e61c5f8))
* **pages:** keep page backups out of git and commit pages on their own ([#218](https://github.com/iamcxa/delegated-engineering/issues/218)) ([27b3298](https://github.com/iamcxa/delegated-engineering/commit/27b3298d4757bd9f2531969f81d1c562fe934be1))
* **pages:** record the digests of the changed dev and review pages ([#211](https://github.com/iamcxa/delegated-engineering/issues/211)) ([454bcdc](https://github.com/iamcxa/delegated-engineering/commit/454bcdca629480d88ed763b5ee187b572e3c1d21))

## [0.7.0](https://github.com/iamcxa/delegated-engineering/compare/v0.6.0...v0.7.0) (2026-12-11)


### Features

* **blueprint:** follow the system into a three-colour dark theme ([#186](https://github.com/iamcxa/delegated-engineering/issues/186)) ([1d63898](https://github.com/iamcxa/delegated-engineering/commit/1d638984ad7a5fddfd569e2481d720d2957773e6))
* **blueprint:** pan the tree by hand and put its path on the shelf ([#181](https://github.com/iamcxa/delegated-engineering/issues/181)) ([614de15](https://github.com/iamcxa/delegated-engineering/commit/614de150f7c77b94d906bbf391c4f282cc75a3a2))
* **pages:** rewrite the five workflow pages from the plugin on upgrade ([#190](https://github.com/iamcxa/delegated-engineering/issues/190)) ([e76dfb4](https://github.com/iamcxa/delegated-engineering/commit/e76dfb4c11092740394b6e6472aaff363d28c202))

## [0.6.0](https://github.com/iamcxa/delegated-engineering/compare/v0.5.0...v0.6.0) (2026-12-10)


### Features

* **blueprint:** start runs the canvas in the background and add stop ([#179](https://github.com/iamcxa/delegated-engineering/issues/179)) ([b91146b](https://github.com/iamcxa/delegated-engineering/commit/b91146b88fbe5b0a1f23c1315c7bc58516bd40ad))
* **watcher:** a daily task table of questions to the Captain, time without his waits, and tokens ([#164](https://github.com/iamcxa/delegated-engineering/issues/164)) ([ca9c388](https://github.com/iamcxa/delegated-engineering/commit/ca9c388c40c212092f64ca00709e3e57d9888367))


### Bug Fixes

* **blueprint:** read the canvas address through colour codes ([#178](https://github.com/iamcxa/delegated-engineering/issues/178)) ([e7f405a](https://github.com/iamcxa/delegated-engineering/commit/e7f405a608efd88701b8dd6ea8b8dbb4e7566584))
* **product-map:** hold the cards under a blocked parent ([#175](https://github.com/iamcxa/delegated-engineering/issues/175)) ([d29627a](https://github.com/iamcxa/delegated-engineering/commit/d29627a40e63b8415512daedc4df960cab7c9602))

## [0.5.0](https://github.com/iamcxa/delegated-engineering/compare/v0.4.0...v0.5.0) (2026-12-09)


### Features

* **blueprint:** card dependencies in the map file, set from the CLI ([#124](https://github.com/iamcxa/delegated-engineering/issues/124)) ([900540b](https://github.com/iamcxa/delegated-engineering/commit/900540b485fc62d1fd8a01fada2b2603168a6abb))
* **check:** refuse brittle text assertions ([#136](https://github.com/iamcxa/delegated-engineering/issues/136)) ([ffe2ca3](https://github.com/iamcxa/delegated-engineering/commit/ffe2ca3d36f01a61e7488d1771182c4f730372e4))
* **check:** the walk check holds a changed skill or workflow page with no walk owed ([#161](https://github.com/iamcxa/delegated-engineering/issues/161)) ([9f5ef99](https://github.com/iamcxa/delegated-engineering/commit/9f5ef99e90babc8b0a21a57633d1e7919b97d33e))
* **cli:** report blueprint progress from task cards ([#104](https://github.com/iamcxa/delegated-engineering/issues/104)) ([acadee3](https://github.com/iamcxa/delegated-engineering/commit/acadee3ab7833d204b51a7532cbf8aea69c433c4))
* **council:** hand back rulings on key seat dissent ([#115](https://github.com/iamcxa/delegated-engineering/issues/115)) ([84fc4ea](https://github.com/iamcxa/delegated-engineering/commit/84fc4ea9f652d966d0772b569f98a60ba45a7c01))
* **learn:** nightly pass on a timer, window kept by revision ([#126](https://github.com/iamcxa/delegated-engineering/issues/126)) ([72579b7](https://github.com/iamcxa/delegated-engineering/commit/72579b7b5529567b40c46a1ef2fec2e05c41c8bc))
* list documentation pages for changed paths ([#128](https://github.com/iamcxa/delegated-engineering/issues/128)) ([55dd9af](https://github.com/iamcxa/delegated-engineering/commit/55dd9af17f519bb7ec0c1726c9df4a73a1856f46))
* **paseo-plugin:** panel opens on a traceable line per open card with four numbers ([#117](https://github.com/iamcxa/delegated-engineering/issues/117)) ([9c9fb25](https://github.com/iamcxa/delegated-engineering/commit/9c9fb256fe4acdb9ee775757d764002ae9417db7))
* **paseo-plugin:** stopped cards first, Activity tab removed ([#145](https://github.com/iamcxa/delegated-engineering/issues/145)) ([9c59428](https://github.com/iamcxa/delegated-engineering/commit/9c5942872470a8681b00bcd4a3d5e9093e1ef16b))
* **product-map:** light the prerequisite path and edit dependencies ([#163](https://github.com/iamcxa/delegated-engineering/issues/163)) ([d0cb6c5](https://github.com/iamcxa/delegated-engineering/commit/d0cb6c5dbcfcd7eb16a96e974198e6106d9ebb4c))
* **product-map:** show the whole-tree view and focus a card ([#148](https://github.com/iamcxa/delegated-engineering/issues/148)) ([74eee6d](https://github.com/iamcxa/delegated-engineering/commit/74eee6d4c9be00891120aa7cb12d08bd482003fc))
* **product-map:** switch the open Blueprint view from the CLI ([#172](https://github.com/iamcxa/delegated-engineering/issues/172)) ([1e8d4c9](https://github.com/iamcxa/delegated-engineering/commit/1e8d4c9b7598d579c42b4482ba69bad40685a6a7))
* **product-map:** tech-tree layout, focus lanes and ranked prerequisites ([#137](https://github.com/iamcxa/delegated-engineering/issues/137)) ([55423e3](https://github.com/iamcxa/delegated-engineering/commit/55423e3a298205587167d7e8d53afd64d32474e8))
* **release:** merge a green release pull request once a day ([#150](https://github.com/iamcxa/delegated-engineering/issues/150)) ([3760fea](https://github.com/iamcxa/delegated-engineering/commit/3760fea5417999b04a72e1bba886605047a4a3f2))
* **scope:** refuse a proof line that names a search command ([#156](https://github.com/iamcxa/delegated-engineering/issues/156)) ([d4f94e5](https://github.com/iamcxa/delegated-engineering/commit/d4f94e5a359a96da4855880b5291bb89d6990c9b))
* **skills:** add design-align and call it from plan and dev ([#149](https://github.com/iamcxa/delegated-engineering/issues/149)) ([cc1e724](https://github.com/iamcxa/delegated-engineering/commit/cc1e724c86b94f799c354727daf4ba02094b2b1f))
* **skills:** design-align answers the first questions before any picture ([#168](https://github.com/iamcxa/delegated-engineering/issues/168)) ([1e8719e](https://github.com/iamcxa/delegated-engineering/commit/1e8719ef3ead5775a051c1d17a5885247f9b7ad3))
* **watcher,paseo-plugin:** a card owner gets its notice, waiting cards stay quiet, acted notices are recorded ([#121](https://github.com/iamcxa/delegated-engineering/issues/121)) ([ae80131](https://github.com/iamcxa/delegated-engineering/commit/ae80131fc6be38906d2ee7fd0d0ba3775671adbc))
* **watcher:** stopped cards, council rulings and failed schedules go into the Captain's Progress board ([#157](https://github.com/iamcxa/delegated-engineering/issues/157)) ([14ddf87](https://github.com/iamcxa/delegated-engineering/commit/14ddf8748dc12779802dca952e33b273a80d21be))


### Bug Fixes

* **check:** do not refuse a one-word regular-expression pattern ([#141](https://github.com/iamcxa/delegated-engineering/issues/141)) ([d2e653e](https://github.com/iamcxa/delegated-engineering/commit/d2e653e60878172035ad50e1b2cfaf96ce38e435))
* **council:** fill an unavailable seat from another family ([#102](https://github.com/iamcxa/delegated-engineering/issues/102)) ([1b8211c](https://github.com/iamcxa/delegated-engineering/commit/1b8211ce67fca47f9f885f7cb3dc892d569e76f1))
* **scripts:** a missing state checkout exits 3 ([#162](https://github.com/iamcxa/delegated-engineering/issues/162)) ([45e716e](https://github.com/iamcxa/delegated-engineering/commit/45e716e4ffdb2dd1970654f3aa133bb582432d76))
* **watcher,paseo-plugin:** one YAML reader for waiting on both sides, and the notified boundary is taken under the journal lock ([#131](https://github.com/iamcxa/delegated-engineering/issues/131)) ([337ed96](https://github.com/iamcxa/delegated-engineering/commit/337ed96be3946a095962220072161374742ad44d))
* **watcher:** wake the card first officer and retire a dead-seat gap alert ([#110](https://github.com/iamcxa/delegated-engineering/issues/110)) ([847130e](https://github.com/iamcxa/delegated-engineering/commit/847130ed284215c32b66da5c46fec26847df8f9f))
* **watcher:** write Progress items under the run workspace id, never start a run beside another ([#170](https://github.com/iamcxa/delegated-engineering/issues/170)) ([fd1810a](https://github.com/iamcxa/delegated-engineering/commit/fd1810a26bde8f468ebd91bf8964319d0b0e6978))

## [0.4.0](https://github.com/iamcxa/delegated-engineering/compare/v0.3.0...v0.4.0) (2026-12-09)


### Features

* **de:** de check rulings lists rulings with no ADR mark ([#91](https://github.com/iamcxa/delegated-engineering/issues/91)) ([9b9bc9f](https://github.com/iamcxa/delegated-engineering/commit/9b9bc9fd42983843768deb2ca5df2e09802e100c))
* **de:** de check title refuses a title release-please cannot parse ([58e73c7](https://github.com/iamcxa/delegated-engineering/commit/58e73c7ef07a3f6a12d26d147c426c25ffcbbfd6))
* **de:** de check title refuses a title release-please cannot parse ([7210ee0](https://github.com/iamcxa/delegated-engineering/commit/7210ee0c5e09b9a55fa39f7de51f596403d07548))
* **learn:** the council rules a proposed change ([#94](https://github.com/iamcxa/delegated-engineering/issues/94)) ([569a3e3](https://github.com/iamcxa/delegated-engineering/commit/569a3e37a15ba44d646a71bc553426f522ee9cbc))
* **plan:** check blueprint links on filed tasks ([#96](https://github.com/iamcxa/delegated-engineering/issues/96)) ([84e8410](https://github.com/iamcxa/delegated-engineering/commit/84e8410da3445da553c8257cb81fa61abc8569c8))
* **review:** merge by squash with the pull request title ([#90](https://github.com/iamcxa/delegated-engineering/issues/90)) ([60e7518](https://github.com/iamcxa/delegated-engineering/commit/60e75183fd86bbc395029ce1a0187fc389f55874))
* **workflows:** port dev2's ADR mechanism into plan and dev ([#89](https://github.com/iamcxa/delegated-engineering/issues/89)) ([a7ad195](https://github.com/iamcxa/delegated-engineering/commit/a7ad1955c6f693b2a3d5310ed24aaba839cc6453))

## [0.3.0](https://github.com/iamcxa/delegated-engineering/compare/v0.2.0...v0.3.0) (2026-12-08)


### Features

* **cli:** de dispatch model prints a seat's dispatch arguments ([42c0dcf](https://github.com/iamcxa/delegated-engineering/commit/42c0dcf0b173a1d3366399a09705f47944cb8758))
* **de:** de bp runs the installed blueprint command ([#60](https://github.com/iamcxa/delegated-engineering/issues/60)) ([77cb6e1](https://github.com/iamcxa/delegated-engineering/commit/77cb6e13d74224340ea5896a37cf059578ea13d5))
* **dev:** reserve ADR and migration numbers across workflows ([9d8eb15](https://github.com/iamcxa/delegated-engineering/commit/9d8eb15d57eccc623104d5700da99725b79106d1))
* support Codex plugin installation ([3b048fa](https://github.com/iamcxa/delegated-engineering/commit/3b048fa49be6a2327f215883ad97c4163d4d99b8))


### Bug Fixes

* **watcher:** launcher finds the plugin under de-next ([02b32cf](https://github.com/iamcxa/delegated-engineering/commit/02b32cf14148daca0ca182452d0dc4dcb08e8d29))

## [0.2.0](https://github.com/iamcxa/delegated-engineering/compare/v0.1.5...v0.2.0) (2026-12-08)


### Features

* **blueprint:** name the map tool Blueprint (藍圖) ([#56](https://github.com/iamcxa/delegated-engineering/issues/56)) ([1686aed](https://github.com/iamcxa/delegated-engineering/commit/1686aeda010a761fbe245a125c407179383db42a))
* **blueprint:** one-line install puts blueprint on PATH ([#64](https://github.com/iamcxa/delegated-engineering/issues/64)) ([a7f5b72](https://github.com/iamcxa/delegated-engineering/commit/a7f5b72818226003d4a8e7776e9648ea7d46c835))
* **cli:** de entry with de check version ([8a7098e](https://github.com/iamcxa/delegated-engineering/commit/8a7098eba2066c77a5fe33924cefa56a3b204be7))
* **cli:** de entry with de check version ([03548eb](https://github.com/iamcxa/delegated-engineering/commit/03548eb31e021e3ca9ed1dd737b3166a269f8115))
* **cli:** de subcommands take arguments ([dd62775](https://github.com/iamcxa/delegated-engineering/commit/dd627755b61e7d06bf619430e3831d39c06ee0ac))
* **cli:** de subcommands take arguments ([1303ab6](https://github.com/iamcxa/delegated-engineering/commit/1303ab6967d2504b1f7c0b0d9f8ea84f18bbbe9e))
* **de:** de check walk holds a task that owes a walk with no line ([ce10557](https://github.com/iamcxa/delegated-engineering/commit/ce105576b4621ec5de479e8e853df96272f4b3d7))
* **plan:** ask once with a signing package ([#47](https://github.com/iamcxa/delegated-engineering/issues/47)) ([ab01957](https://github.com/iamcxa/delegated-engineering/commit/ab019572b1c99a77f36aad33435797fc69d7310f))
* **starmap:** one command starts the canvas and prints its address ([#49](https://github.com/iamcxa/delegated-engineering/issues/49)) ([8b7d749](https://github.com/iamcxa/delegated-engineering/commit/8b7d749ab48ce48ecc769065579a865b9fd51eb6))
* **steps:** refuse an ask whose steps have no record of being run ([127eb42](https://github.com/iamcxa/delegated-engineering/commit/127eb423f29a2136283f58c6a7dd33f74bb1cc9c))
* **steps:** refuse an ask whose steps have no record of being run ([f97ac27](https://github.com/iamcxa/delegated-engineering/commit/f97ac27e2c8ac645767e0fed68b8ef5525955dd0))
* use three model levels for worker dispatch ([01d8764](https://github.com/iamcxa/delegated-engineering/commit/01d876404a1e802ee67478ec3801f8694024a0fa))
* use three model levels for worker dispatch ([1cc3ed8](https://github.com/iamcxa/delegated-engineering/commit/1cc3ed822f75eee5f402a1ff2fbc4d1cce3da057))
* **watcher:** show council history on the activity panel ([#43](https://github.com/iamcxa/delegated-engineering/issues/43)) ([7192895](https://github.com/iamcxa/delegated-engineering/commit/7192895d0e5bdcae340ed0bbe05a2172025fc443))


### Bug Fixes

* **ci:** restore release automation ([aa04108](https://github.com/iamcxa/delegated-engineering/commit/aa04108022949f9ce42b890e3ef78f218eedc79b))
* **ci:** restore release automation ([74b427a](https://github.com/iamcxa/delegated-engineering/commit/74b427a207c628852096af164d8bf678c33f34d6))
* **de:** read latest verify report and walk reasons ([3dcb910](https://github.com/iamcxa/delegated-engineering/commit/3dcb9100ecff6db579a7b021d721389a233d2fbb))
* **de:** register and hold unsupported walk criteria ([f75abc5](https://github.com/iamcxa/delegated-engineering/commit/f75abc5288ed9ade399957e740a9ea80d8140483))
* **learn:** look up each workflow's state once per check ([cd5d7c4](https://github.com/iamcxa/delegated-engineering/commit/cd5d7c4098ac4c2a19806d8db8ecb4dd746b64ed))
* **learn:** look up each workflow's state once per check ([9b3c6d3](https://github.com/iamcxa/delegated-engineering/commit/9b3c6d355b6dd2b51652b5014c79be190d19c7a2))
* **progress:** reuse hand-made tickets and mirror ownership and status ([50d68f5](https://github.com/iamcxa/delegated-engineering/commit/50d68f587b03e828ed6262d6494b9abdcf6ad350))
* **progress:** reuse hand-made tickets and mirror ownership and status ([ba219ee](https://github.com/iamcxa/delegated-engineering/commit/ba219eec0daa3c66746e95e7f7de798a65d668dc))
* **review:** honor project merge rules first ([b4b57b4](https://github.com/iamcxa/delegated-engineering/commit/b4b57b448e5487ffde6a69bd0ed8fe58d07ed900))
* **review:** honor project merge rules first ([55d41ff](https://github.com/iamcxa/delegated-engineering/commit/55d41fff9cb0d2ed643cd4399bb54fca82538081))
* **steps:** hold what the check cannot match exactly ([61cf9ac](https://github.com/iamcxa/delegated-engineering/commit/61cf9ac6179ef386e3ad2064af3804a7af0a902a))
* **steps:** strict forms for commands, links and evidence ([7c7cc83](https://github.com/iamcxa/delegated-engineering/commit/7c7cc8392e91689c0890b082d23efee80c9d030a))
