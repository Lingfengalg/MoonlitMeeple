# SPDX-License-Identifier: GPL-3.0-or-later
"""Audit optional FreeKill mobile Lua in an isolated directory. Offline unless --fetch."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener

ROOT = Path(__file__).resolve().parents[1]
REV = "2f21f423486d155b83ab0dcc1de2e6400f1ff6da"
STAGE = ROOT / ".local" / "mobile-candidate"
LICENSE = "94a9ed024d3859793618152ea559a168bbcbb5e2"
ROOT_INIT = "893a18427d152a71e78a6996330ec4f636ee8266"
MAX_SIZE = 524288

# Pinned path + blob pairs from git --no-lazy-fetch ls-tree -r <REV>.
# No arbitrary package names, user-provided URLs, QML or media are accepted.
PACKAGES = {
    "mobile_rare": {
        "init.lua": "13a1c962049f20b0046ae3e57465323ca909e944",
        "skills/aosi.lua": "8feaea42486244ad9560909bdf4f3dfed5eaa86a",
        "skills/baiyin.lua": "e51aab61eb78a930050f1a477726fd5416e3a367",
        "skills/baoxi.lua": "4d786a09435007757e8d64fa99d45da2b3597ba6",
        "skills/beirong.lua": "8605d2deb74ff7d328514419b6152b441d819fa4",
        "skills/caiqiu.lua": "5c71a3bc35ea1a5bcd1da2a3e5747e7b2806ba92",
        "skills/cangjia.lua": "a2137c77dacdec7fb966b070c22b0da558b739e0",
        "skills/chengliu.lua": "7adb134732367b7f4d168336b21fdde1fc5da052",
        "skills/chihe.lua": "0fec0de7f503882706f05ca18b8a8738f4a9b689",
        "skills/chiyan.lua": "7b6fa44e950cba0f7e323c8b9d0a576c2fb615a6",
        "skills/chonglei.lua": "99a6deb7b44f96c2e739b20d3bf858066f7b0ef5",
        "skills/danggu.lua": "d92d6621c3ee47d40a14c238e8e21e479dbcf7c5",
        "skills/dangshi.lua": "3e99e9884dd2014e9441ed0f68f948fa3e186302",
        "skills/dongjiao_weizhuang.lua": "3e5f0a34e89557cf3d6c1acd39e1cacbeb36c6d9",
        "skills/duanjin.lua": "b5a1894f79bd9373d75e32a6433feb3b66ee16b5",
        "skills/dujin.lua": "a328b870ce86631cc77b34d8efe1e012ae1ead47",
        "skills/duohui.lua": "e8349c2fc97b182b41cb8002d4dc6ec1e032708b",
        "skills/fangqiu.lua": "043262e6a6b61f481d1c18c7218b3bf17f2a3078",
        "skills/fenyin.lua": "77f1864904e80a0dad40b817c47af5937bee2011",
        "skills/fujingy.lua": "330c1d681a280f758eef64e26b2e83c4ecba7620",
        "skills/fuyu.lua": "efad77719838a040f85ccf3ee18c17106bf427b9",
        "skills/gaigong.lua": "3bd84839ad1ef5687306c021c646a6b8d5d47861",
        "skills/gongli_pangtong.lua": "1dce68546f4f6e06788bc6bda3ce4448a51c7e91",
        "skills/gongli_xushu.lua": "9d46b9ad2b72c43a1c6bf36698f76f3e33d719c4",
        "skills/gongli_zhugeliang.lua": "50f2d37d0bb0164b79cbeb70e1f0631744a41b67",
        "skills/guli.lua": "af32730d81ad90136064a3448a43e5d5125e19eb",
        "skills/heyu_lidian.lua": "d5a65dbc04816f881a47928f23dd89c57950ed95",
        "skills/heyu_yuejin.lua": "0583672cb4f1286ef074cf900d3776a11283da5a",
        "skills/heyu_zhangliao.lua": "ed0d00b53873011c1d4d6d8358789620ad94e7a1",
        "skills/huanshi.lua": "2f3a6c6183960a0d6a5fc0b14b58e5c2fc7fc045",
        "skills/huiyao.lua": "853c88d08b3e47543517b36b95f2159ee0649afb",
        "skills/jianlv.lua": "dd6fba9bc6b1ddc810de065425310ef32a8de32c",
        "skills/jiezhu.lua": "f0a51eae3a2d9faae909a6e076df72d3db35d093",
        "skills/jilue.lua": "ca7186533c12fc3f403984a11d4fe4775c0d6813",
        "skills/jinfan.lua": "9a16dcee399abafebd6220bdc1cb50be81532551",
        "skills/jingxie.lua": "b129d0dab2b72c3379a8eb378a231f102f5f31ee",
        "skills/juechou.lua": "ecf6684efdcfcf7d1ebdf9d93a7cdb95d86011d7",
        "skills/kuangcai.lua": "ca23e0567be645d12f65f22ad5024d76a72e84b5",
        "skills/kuiji.lua": "d8967cb77aa2c7ad8a49e140ac08257774f11519",
        "skills/lianpo.lua": "29229d03c59155a36572b08bebc0cc14409f6b0d",
        "skills/linjiang_lukang.lua": "8d4c17a148412dfab3fdd68bb1969c2ee899d0fa",
        "skills/linjiang_wangjun.lua": "743d193942c36c57e9c5b0e54bcbfa802c4c05c0",
        "skills/linjiang_yanghu.lua": "aba036b6d473bfe56a1d42ea4e5c357b4de49300",
        "skills/longxiao.lua": "9b42ebdd9b97c86667f31fcc7fd4566214020e9b",
        "skills/luocai.lua": "ff89a6fb0532264449ea29cb89706c8ed775cdd7",
        "skills/manjuan.lua": "e497b7aa0fedb948e43d5a4737a2d89917384f96",
        "skills/miaoyu.lua": "e5fe41ed501146a698523234821392c4fd442c49",
        "skills/mowang.lua": "ef1603ec63b07fbb1564c3d8964c977fb373606f",
        "skills/niqu.lua": "0b9bc9d16e0901f256b773ba6eea186c3552977c",
        "skills/picai.lua": "d1849311b224930c1447a5ca6af2dca9af550efa",
        "skills/pingcai.lua": "e6ebabdcefa21730e839f207279760453d5dd652",
        "skills/qiangyong.lua": "4d0a956627ad1edc833cb87de0c1a5a30b645d1a",
        "skills/qiaosi.lua": "5b06fc1f484298c210b7fc1c752a05cb015d770a",
        "skills/qihui.lua": "eec17d4fd743cec2c03e6d32531533f153904090",
        "skills/qishe.lua": "e35736d7d68177d6227509b03981ea9fdebbeba4",
        "skills/quchong.lua": "960e673293a889ecc620567ead292a6ed851a059",
        "skills/quesong.lua": "78e6b51f46de56292ceffb45d299bdc24f99eba0",
        "skills/qusheng.lua": "340deab3037f1f7a7e1d680506cb1409307a5144",
        "skills/renjie.lua": "efef3a8f703f9eb4221d63ff72b4b18be1f2585d",
        "skills/shanjia.lua": "4be8988277987be7bae8b8bc388c7ec1bef34681",
        "skills/shejian.lua": "4b9ba9eeb561afcd145114c3c625b90d9fb31455",
        "skills/sheque.lua": "51f493dc63ebda3fae5d7292a4e4490a409cad0e",
        "skills/shidi.lua": "d1831f2f8539dfecd1fcdafd709530993bf7893c",
        "skills/shiwei.lua": "bff86ef833ece2850a4cc7e9fdfa4c31ff7d9a58",
        "skills/shixin.lua": "b62b91f745eb26138e79b7042006954abb27a820",
        "skills/shuli.lua": "56286aa7634f941fef33f8dd519b4e133751bbb1",
        "skills/taoluan.lua": "eb86b437828ece8683863cc8875dff7f6a12f3ca",
        "skills/tianshu.lua": "1df652d3e10e7b5e5530ba44635620db02025949",
        "skills/weifeng.lua": "f75857e5ad0e63350533f904c5d9c2a23c09444c",
        "skills/weiqingc.lua": "84531ba4fc0cd02853492d41f75eef9b71d4acb6",
        "skills/weizhuang.lua": "ed58c939ae4516c7b4508b8bfceff0b6f8b1bac1",
        "skills/wumou.lua": "d9a514f162cdedd02e742e6e270c0905a75d5aac",
        "skills/wumou_slash.lua": "c8a9572bb2dbfc810d9f3c9383159f00ac0388cd",
        "skills/wuqian.lua": "31f338a29ca4f2182d2ed33b8204a22f33ada657",
        "skills/xianjian.lua": "943fd1179ec45af101a83d74061618007b416e47",
        "skills/xiaolu.lua": "f2987ee319466c26b4559a9947a14f99ea526365",
        "skills/xiaxing.lua": "203d1af82c55653dfdb9f6029fbfe677b84390a1",
        "skills/xichang.lua": "6474efc21f2ae647d068e4a5a982be0e84c67211",
        "skills/xiongjin.lua": "1e97d3a64fbaa14a259af7be98360867c658e6af",
        "skills/xiuge_weizhuang.lua": "0b4c438ff3163a6b2ccfdc5e94dcdac37af24e78",
        "skills/xunjie.lua": "64c51780061abd32c44357e1797cbfdf0fb11d1a",
        "skills/yance.lua": "c87787fd106f3575bfb8d5a232db5dac3a88b0d1",
        "skills/yangming.lua": "9e11d5cacd82bb8812a035cabd59256fa453f7ff",
        "skills/yaozhuo.lua": "de4360bc0710989c5e2551cc052f5eb7ac3b9b55",
        "skills/yinfeng.lua": "79cb7940d3533cee7f1c07dab3588785f2d041ac",
        "skills/yingjian.lua": "b8611fa8cf26f3c57a9362ab9da2462232b490f7",
        "skills/yinshi.lua": "574d13c292c9efefbf7d5537bb5b3277734a2d8c",
        "skills/yishi.lua": "8230f183420745a8710fd76ae25741c9437904bf",
        "skills/yueyuan.lua": "881d36b4005a5553095b1ab8d28f34993dd49431",
        "skills/yufeng.lua": "d27b68a9aed37749197788826e7ebf78152ec440",
        "skills/zhanshi.lua": "a0e6bb23cb8dc67fd335525b5989549e03f1b1fe",
        "skills/zhenbian.lua": "6b2b35d943cbade67cdd39fe649a28361a4d9f05",
        "skills/zhengjing.lua": "120e8fbf31f9dedbd0d2f28d8cb5d80660696688",
        "skills/zherui.lua": "018b63b2cebf1b227796042f32ed8b1b3bde0d9e",
        "skills/zhilve.lua": "407d9515fc6573e46cc64c97bf34d57ca744abc5",
        "skills/zhiyan.lua": "7dbe43a4b2c8cc5c62110ed466608221cc5f634d",
        "skills/zhudian.lua": "a92e71101349b28e36b1ec958a1143c12b23ab25",
        "skills/zimou.lua": "5e77b1f6afbc44fcc630926ea97d75ca88cdf3fd",
    },
    "yj_ex": {
        "init.lua": "2b433641e9e80c47d159dd85c69ea83bcd057ecf",
        "skills/anguo.lua": "009ad2b3c4a21fe0ab322037600f3c709b86598f",
        "skills/anjian.lua": "341d9fcec388af327b1d60d57db1815662e159d1",
        "skills/anxu.lua": "16c5be1bd237c9816e51bb7d72b2cf6051589e15",
        "skills/benxi.lua": "46b5d19952808c75d9509752332ce7271f63fd62",
        "skills/canyun.lua": "a18d38b50f1710f2fbc299bffb738a2d0db42f8f",
        "skills/chengzhang.lua": "f696434771a83945c717f1c5b37546927d6ab58a",
        "skills/dangxian.lua": "bd3cca1264e101b4cc76e0c3024747a3d68bccc5",
        "skills/danshou.lua": "0163eaca1b8ef285e2e9e07b550cfefbc0c6eea8",
        "skills/danxin.lua": "0cd6835fe26aac34ce5b00542b2a4bba3543048c",
        "skills/dingpin.lua": "c9318772c233943ac0099b327e55e847bb57dcdb",
        "skills/duodao.lua": "ea53f0e650ae7298117c5b6c22c63c888673f554",
        "skills/fuli.lua": "a28c1ba4830c693692307a66550df0925efb9386",
        "skills/funan.lua": "66a69ca0c3a1256e292266b342ba8225fa941f32",
        "skills/ganlu.lua": "d9dea9d7d44c54e42ba1713261ca59e51b0737bc",
        "skills/huomo.lua": "374e332009902404de7db7678cbd6c2be33d0943",
        "skills/jiangchi.lua": "fa9be140b4ca0c80dc63354a4f8946b46408d754",
        "skills/jianying.lua": "85fda95c69be1d024acd35460b7d716eb3f90a59",
        "skills/jiaojin.lua": "8aab2b71e202c023afb9a365009c975064f4ffa2",
        "skills/jiaozhao.lua": "d5c99ad4c4663d7a9336f5b0c6bca6186e6f0f4b",
        "skills/jiaozhao_viewas.lua": "59431850e6ad30a81373d8257610931e29f72265",
        "skills/jiexun.lua": "c122b3b3e61310e584a6dd2aa94276ef42e3ec6f",
        "skills/jieyue.lua": "a91250f2cd3bf61d77601e655ac1d365ade2f5c9",
        "skills/jingce.lua": "910560f8572ce10987ce60f3ef02ad28d78e6708",
        "skills/jinjiu.lua": "0220298d027b31b40aa119177ed7585778d1c76e",
        "skills/jiushi.lua": "6175692ad74921a6f4191ca29126c7a9c8d45078",
        "skills/juece.lua": "ec951e64afa714eca1e4c578ecf236ad1241b466",
        "skills/juexiang.lua": "4ada78678d0e48165b922e14fa0cf45998803033",
        "skills/junxing.lua": "5a7aeac9c2431628bfd7d1d5ef4e7ef4436fe1ef",
        "skills/juzhan.lua": "b41cd2a1d7916ce981ff823e71f18387edeab11d",
        "skills/lihuo.lua": "f6728e5a24f684ee16df786f4294b43f1ac1e614",
        "skills/m_ex_bingyi.lua": "fa2557b1e8a7a9b5bdbd398ab844ed3016a11af6",
        "skills/m_ex_gongqi.lua": "4c831e641691f4dd27fabdb330daceb24ae540e6",
        "skills/m_ex_shenxing.lua": "ba315bd9c2da581505b36323edcbcd0d3768a8a8",
        "skills/mieji.lua": "c6ac821a2f23d1fae4d697a70a722ff899d37058",
        "skills/pingkou.lua": "d9b4f3422f1043a3f3e82cb74426fb2a417dd498",
        "skills/pojun.lua": "3cb6961ea56eb5dc692876ec4132db4ca76a43a3",
        "skills/qiaoshui.lua": "a2e1cc1c2d828460b1995cdd75aaeb467eb02357",
        "skills/qieting.lua": "9f17f3fe4c1966200d5c08b92a6ed26d25c40147",
        "skills/qingxi.lua": "c96fb112eed5eae8be0ee795b2a871de7eea8655",
        "skills/qingxian.lua": "05c097136e5073f1fb7fb40c2c4349a40f039e8b",
        "skills/qiuyuan.lua": "5c9d06f6415bd7a991c6e3f8aaca54a27f62bc32",
        "skills/quanji.lua": "c28ef2017c3152f880ea4cb6e0070ee3d9fa2066",
        "skills/sidi.lua": "bfb4a36bc740a7f995a38955e477fdcb2f14fe88",
        "skills/wurong.lua": "92211bcd7ba772a7f62c42962bec099784eba144",
        "skills/xianzhen.lua": "336aefd276123aceb6be2e16f8bc1604b2fd0edc",
        "skills/xingxue.lua": "4694cfc62f26e16a11e713ba85368bd42a60ac05",
        "skills/xuanfeng.lua": "715e646e8bca989852ff1fdd0ba1ffd10e3750e8",
        "skills/yanzhu.lua": "9421b31df0a09f419bb033e9dca22b608d940c30",
        "skills/yaoming.lua": "8903a6be7844259054c613e44567a2f06f493941",
        "skills/yicong.lua": "e99c88503845896140e88fe5e6d352a06e891625",
        "skills/zenhui.lua": "09eeb5779c842be24bdc3d52c00823d732f645b9",
        "skills/zhongyong.lua": "caa537aa12ec398a5e9cb8a217678c61341a2fb1",
        "skills/zhuikong.lua": "a3d7d6b64e05b2cd3105c4bd43dbc34299e917cf",
        "skills/zili.lua": "802ce88a53006e5176bb16b127289a49d969b257",
        "skills/zongshi.lua": "31687a08956b1e2e09cbcdcacd543c5bba342379",
        "skills/zongshij.lua": "b5c2ff180c7550619c9ba1f8fbcadaabcbaa97b2",
        "skills/zongxuan.lua": "ecfcd03b740b9bf2f4da7ab9a52adcdb0a108178",
        "skills/zuoding.lua": "60610091ee4397d1e74471dd86738d2f3094860c",
    },
    "mobile_lxxh": {
        "init.lua": "a8bd0cbc0043ddb76b211a135cbe85e9c25e1e56",
        "skills/beiming.lua": "3ce92aebb3814c4610d1b38b84c8de61d8de17fa",
        "skills/beini.lua": "db9f236283bfa5f6f43d91af2482ef99290d2417",
        "skills/bifeng.lua": "e10fd6ca33d2ac1ec7c3dc3691098c7a8e1d6101",
        "skills/chenjie.lua": "91570a0151ca63d337fef983c4e9ef413a59003d",
        "skills/choumang.lua": "170c289b70b17caeba7662cbb0c38387f65ce35b",
        "skills/cuizhen.lua": "3655ba4d502c8104462dc930f3c0be5973e42635",
        "skills/dangyi.lua": "246825ab551238e025369433a5d7f700fa3b2d84",
        "skills/dingfa.lua": "995b6d0cd65bff324b6682944ba3f6817a598de2",
        "skills/fangzhu.lua": "b75955a089802333284b50536763166338ba6ac3",
        "skills/jiushi.lua": "1b0a91d0ff0b1a38b0c7e081caf450e5bd6584ec",
        "skills/juejin.lua": "ce0e24bd7fc8c69d1da675ab0846f32e82b0bdb7",
        "skills/kuangli.lua": "7e7fdac00363dc575170977af582c3f357f42c5a",
        "skills/kuili.lua": "941aee058cc5d470e1689801140e8ab8279c5f7f",
        "skills/panxiang.lua": "f2c01ed8d4f82b94cd837a57ba122cbef16e2af7",
        "skills/qianlong.lua": "166a2506cdbd2ad2b8433d275777d9a7ef2182da",
        "skills/qiantun.lua": "3157dfe5821310ebc3164902858c4313869d4be6",
        "skills/qingzheng.lua": "438b086c597bdf2f68164bd14cca5a8ccec906d1",
        "skills/shishou.lua": "8b68b1db67efd99effa445b8fdc092edea19bc69",
        "skills/suwang.lua": "95c9b05f823b8176356ee4a5be714d07bfac27a5",
        "skills/weisi.lua": "3868390ee7042d0842a3aea252ecc920f5a1de51",
        "skills/weitong.lua": "d134ff4a7243f1d3b93683b322a150db651a18fb",
        "skills/xiezheng.lua": "f75b9d2874d38a1b240d365c3e02abc4831612e6",
        "skills/xiongsi.lua": "bf0435061e76e7d4df50bed8f42c2504cc40bda1",
        "skills/zhaoxiong.lua": "0a1d1082db269539f2ae1a67c8d67fd1c7d88f57",
        "skills/zuoyou.lua": "c17af40ad933bc5c6ad0bd14408a8f0c9bed1f6a",
    },
    "mobile_bingshi": {
        "init.lua": "c9a93d8d45b34830bd0e42d2f08414d6dc45c580",
        "skills/bihan.lua": "a2172b634b3a6b5c3796155dd229ca20dd20221f",
        "skills/ceduan.lua": "2d10e1e094bb77e7cfd04d786c0d52b4332bc5fc",
        "skills/chenshe.lua": "828f0516b5b42e7103d4e0c66e3bc061221e90aa",
        "skills/chiyuan.lua": "9a9002375e771a223b42caf11f76c1abff2a23e7",
        "skills/chiyun.lua": "e477c3ffd727d3a4d64b6ba430d41fadebba7579",
        "skills/chizhang.lua": "642318cea47dbdfd6864f321a25457dafb4462c2",
        "skills/choose_path.lua": "363c9e8d2193ca0bc8619898a72e107cdadc23e9",
        "skills/cuifeng.lua": "e6b7202530a72eba675c586557f0947d8bad37b1",
        "skills/cuixian.lua": "8703d2cc049b0ab5e2a60f9baa1f7972b580e636",
        "skills/cujun.lua": "f0ec9bf79aef30be039faa7687b5d75dcf57cffb",
        "skills/daozhuan.lua": "726cb82d77ed80a81d3f5bc8ee4fa1be28e7abca",
        "skills/dimeng.lua": "d53db55c9cf20185d3fb141ae3abc9ee3f37cb82",
        "skills/dingpin.lua": "2b91035957b1ea588db20c80d2463ba287f225c7",
        "skills/duanyang.lua": "7cb68583a83114e7aed1d6e117508bc4e83c69cc",
        "skills/duzuo.lua": "f6999ed4f8b6ee5dd3d53712dc6dda930215f288",
        "skills/erdi.lua": "5aac1fb4aa8f66826cd3d94d04bf67686baa2d3e",
        "skills/faen.lua": "09ad4666faf59d1a722e69746db3e6ff2a72c85e",
        "skills/feijing.lua": "1f4e9ed50e1cc8037673a13c08ee3abccf4c43d3",
        "skills/fentao.lua": "2a4ed35c25d88c0233b35ee695e7b8248d42bbbc",
        "skills/fuan.lua": "6fb6174943c48bc98ebd4019381623b64ed67945",
        "skills/fujiy.lua": "0e7e69346f471060a3e0e1eb08b446915c42d8a1",
        "skills/ganggeng.lua": "21549667e0f43d31eefb76b6fda3cc1c33f7129b",
        "skills/ganjue.lua": "79e02c5741a5ad61bd2586f3d74565bac0570c5c",
        "skills/gongmou.lua": "690ae5fe794d4712602a528ea098a9fd9b445d67",
        "skills/guansha.lua": "dd18bfd02b5b4a05cb701e856b1fa4df45755c84",
        "skills/gushi.lua": "ce51082dad5122c05db2834fdc43e4f5e98d8669",
        "skills/hanzhan.lua": "f59dbb54251f27a3ede7e15e13d668964909e257",
        "skills/haoshi.lua": "6770dd9614d4479e50a21367c29f13b8b4425e90",
        "skills/heyun.lua": "4a802d1e46d6841942a6aea1bd4125da9df53223",
        "skills/hongyic.lua": "3b2c9ec8f6ed14b7c7fc17a3abd05924efafbd0e",
        "skills/huilv.lua": "84d391444499d56c4e7130720daebc1dff74dea8",
        "skills/jianji.lua": "42a960e9cecc67497b7597c7b2a4aa03fa4de4b7",
        "skills/jiejie.lua": "0bdab1ecfafa6bdaf7903deeb7a32fda8cd7fab4",
        "skills/jiejie_active.lua": "81c512ba6816555d5fd3bf1768ae8281c0eead64",
        "skills/jixi.lua": "5fe1316dad8e1f53a74d21758135b72c1d98c4ea",
        "skills/jiyu.lua": "50b5c9a602d72de914fba0c6259cfe9f0d318c64",
        "skills/jizhany.lua": "98a81fb935caf17eba0781afe6a439ec98f2018d",
        "skills/juexing.lua": "cd8a499824e16ce9b71c7b1017e257f5566a54b4",
        "skills/juguz.lua": "75118e212b1df89beb2387e871fbfd00d20235e1",
        "skills/kaiji.lua": "ba791a51a0fe50f7c254bc3b7739a0712c2d6a8c",
        "skills/kechang.lua": "217449806599764104ed5c5f66f027ba96f23b1f",
        "skills/kuangxiang.lua": "c266d61bb16868488637e4e00e53b684266060e2",
        "skills/libing.lua": "8d6c3c079fb6728d185522b0dab289584e92a823",
        "skills/liezhiz.lua": "8008009415730cfdfad8745280ae9a3b68dec998",
        "skills/lulian.lua": "cb3ac206f72f31ebeb787e4345720512bc2e28f6",
        "skills/lunzhan.lua": "08dc615be792819c6c75ffb663d0e73fffbd188c",
        "skills/m_shi_kuanggu.lua": "a767283b91c46fb7cfa0c5e7fae29bc8ae225a22",
        "skills/miaolue.lua": "80133184758bdcc35719caf294f9e58c60235c24",
        "skills/nigu.lua": "9a977a04cf63f04f2ea275a53d8ec803de124b4d",
        "skills/poxix.lua": "df580e18230b2ed2eebe2d0c1fddc93bfbc5294e",
        "skills/qingdao.lua": "20428fe7e7b52e8e7fd3217b06d2edd23fa10d80",
        "skills/qingshix.lua": "ca1be98569233dddad05bfd9e96f9a53e14fc8e6",
        "skills/qingyan.lua": "ba3bc6185037d5f96161ddb5c619dc2953db17e6",
        "skills/qizhou.lua": "1bc18b694e126708ba743c0f1c4b3c2a7e45f9e3",
        "skills/quanchong.lua": "33f1e35a196ecb568247f399bd85a1b16fbb4431",
        "skills/renxing.lua": "1f0725ba9dadc1b2e55b24af45a0a02857cfc9e6",
        "skills/runwei.lua": "1377aaa212ef741841c80712ac2cb2c790854905",
        "skills/shanxi.lua": "2f2b8d1eba4671d2b9284280c768a6d1c5c1df62",
        "skills/shepan.lua": "fa05c6ef11ca118ee3e0c08a366e01f75a04b695",
        "skills/shuanghuai.lua": "63aa0d86a3a3c4ca4beda966082361e5f32aae33",
        "skills/sifeng.lua": "6f1068233f035d6191275e2d9aa8d0e467a47233",
        "skills/sijian.lua": "d3f8700dcd27f725a5a11cf4a9a08c551f6b0a6f",
        "skills/sili.lua": "99d37356f6cde575a992a7be9075a4734cc2eb70",
        "skills/sizi.lua": "f13e95f35938f2e0b3f1228e2e9d627e69256bd3",
        "skills/songyan.lua": "81e83ae79415282f191f87fdcdd930f342acc59b",
        "skills/songyan_viewas.lua": "5bc3de11b85dfb92142301da571b7fe88d87f80c",
        "skills/tanfeng.lua": "7ebd302f01847bd1f34afcc5a726d4d8e939e510",
        "skills/tuntian.lua": "1ffc02004b9ad55632976c50d793f5f7ff016ffa",
        "skills/wangliec.lua": "7c9b0b3c8b7c8497f9f917ff9ace724c664aab93",
        "skills/wuyiz.lua": "686a83613e28c8d82e185ce048e867b8f26be2a9",
        "skills/xianshuai.lua": "acb3f663b6d02c3829d06cdd8f7ae8e99484ee56",
        "skills/xiaoge.lua": "a634d9815aa68abd3ee43fa50e456d1636dee1f8",
        "skills/xiayong.lua": "5ebb10b337006c0c3c6c74567efd3c8ad9d42c45",
        "skills/xiezhi.lua": "4e2e0cf3ea26a5943e0f77951de4401b9d8bb694",
        "skills/xiongtus.lua": "6a456d5a3ab71ee60f9144c5c80c3977218d6ed6",
        "skills/xiongzi.lua": "7d576ff9376edec04eba7ad13b6ec210da1ed0d7",
        "skills/xiugeng.lua": "572c9fb4f08c43fe343f17cb7d5799cba4a8b069",
        "skills/xuye.lua": "f649cb8d13df3dcb57feff69e3207807bf87b166",
        "skills/yanhui.lua": "8ea22cba214a0a6ae9cb5a1a0a2c2d30c0b34705",
        "skills/yingjia.lua": "ec70559217e3fa23e6119afe317e74b48ce8b0d9",
        "skills/yinhui.lua": "def4e92e99830fd4fbc8df0755e6e9d3435ce1bc",
        "skills/yinxian.lua": "58da20c85e2289b23b5ca5b835ed15a136b01e7e",
        "skills/yinzhan.lua": "f6b93ea3f8105f30533c30074aa72243923a5e79",
        "skills/yuanmo.lua": "03976b4079798cf3a4220a6a19c6c7a103169a70",
        "skills/yunan.lua": "4c7068e650a04f27891b1ad3495cf235632d4294",
        "skills/zaoxian.lua": "3ea1e8bde6efea5db13dd7711598ca25a3f8ac14",
        "skills/zhanlie.lua": "53d83f66e86ee5a4c35e66f3f55152b1b63dfc66",
        "skills/zhenfeng.lua": "9e05a757dc6abe1f761d97df19708e102307290b",
        "skills/zhengshuo.lua": "8f0a8e47410236ba2e3f5793396a4635a4f660de",
        "skills/zhongao.lua": "67d2e5449ae4c190fa765bd0df615ba80b1b5324",
        "skills/zhuangshi.lua": "55f40af46765f8c3a57679d79ea49fc3795e3404",
        "skills/zhujis.lua": "f4821f649d4a97410f6ace4c70d76413d147ef21",
    },
    "mobile_derived": {
        "init.lua": "ee2941af75747e0520a9b9617ee13c0532499fbc",
        "skills/catapult.lua": "405519587d3ad2c8a03de3102ad8687cd88765f5",
        "skills/chouli.lua": "69ea96cc964a48e6a3843a081032c4b6f39ae21f",
        "skills/defensive_siege_engine.lua": "0ca234a7dcdaf3d7ad49e1bb8e5f262f8b9f2359",
        "skills/ex_crossbow.lua": "fced93a2f2e38a101ae5bf06256332e69419232f",
        "skills/ex_eight_diagram.lua": "48ce3fdeae4b909840963ec96255a367a514a410",
        "skills/ex_nioh_shield.lua": "1af3f8f7c80b2a1e5b4b9e14920bda560186553c",
        "skills/ex_silver_lion.lua": "e18b783e20b466159fe4b3aa5e78b4e415ef9ffd",
        "skills/ex_vine.lua": "06190da07e7b94cfd56b8c0139c7e3b0829ce9d4",
        "skills/m_liuyi_liulongcanjia.lua": "d6fa982be527d6ad2c548c849d053d02e2eb9d3c",
        "skills/offensive_siege_engine.lua": "6abb1e08405063c185df6f01553cea9b0dc716f8",
        "skills/xuanjian.lua": "131d368c3e7133d67f1d8df7302900193c6519d1",
    },
}


# Non-mobile dependencies use their own pins, licenses and roots.
DEPENDENCIES = {
    "mobile_util": {
        "repo": "mobile",
        "revision": "2f21f423486d155b83ab0dcc1de2e6400f1ff6da",
        "license": "94a9ed024d3859793618152ea559a168bbcbb5e2",
        "files": {
            "mobile_util.lua": "db24b6e20f6826afc88c1e9b11a2be6cd0dcb084"
        }
    },
    "forest_skills": {
        "repo": "shzl",
        "revision": "20e0628108ab1a4f17f8f8b7694b5e36e8a01af5",
        "license": "94a9ed024d3859793618152ea559a168bbcbb5e2",
        "files": {
            "pkg/forest/skills/fangzhu.lua": "2c081b73d232fabae38540725cbb911806d570b1",
            "pkg/forest/skills/wansha.lua": "6143ab1ea2f670487e345ad50c238edef6bbc970"
        }
    },
    "god_skills": {
        "repo": "shzl",
        "revision": "20e0628108ab1a4f17f8f8b7694b5e36e8a01af5",
        "license": "94a9ed024d3859793618152ea559a168bbcbb5e2",
        "files": {
            "pkg/god/skills/kuangbao.lua": "48717133cc295d45b0e82cc3b196622b91fc010b",
            "pkg/god/skills/shenfen.lua": "4e7ac7433492436c7d346b1066ab87367adb3616"
        }
    },
    "paiyi": {
        "repo": "yj",
        "revision": "f704d22aea70558d247ad57bf28e96bb33dcf8ce",
        "license": "94a9ed024d3859793618152ea559a168bbcbb5e2",
        "files": {
            "pkg/yj2012/skills/paiyi.lua": "11c55bdd1161c0564ffbd5e4bb098d991ec80f83"
        }
    },
    "yj_ex_skills": {
        "repo": "yj",
        "revision": "f704d22aea70558d247ad57bf28e96bb33dcf8ce",
        "license": "94a9ed024d3859793618152ea559a168bbcbb5e2",
        "files": {
            "pkg/yj2011/skills/buyi.lua": "f5cd2b5411d35dafe66529650d738b6b9033c06f",
            "pkg/yj2012/skills/chunlao.lua": "92fd2ac7e421f6b4af6e0a1ad73d1a1b88fd7640",
            "pkg/yj2012/skills/jiefan.lua": "1a90de9f45df5af579cb6091f69eccd97edc03a2",
            "pkg/yj2012/skills/zhuiyi.lua": "636c53d882a923762402520830ef28d9d5727005",
            "pkg/yj2013/skills/fencheng.lua": "f38a0d06bb24defac7c0ea5b99e430cb9d654288",
            "pkg/yj2013/skills/yuce.lua": "b8d9292b661710dd126b146e159fdaf76fe19b64",
            "pkg/yj2013/skills/zhiyan.lua": "9335f456082f06d8c7d3ca088ce86c6aef48f3ad",
            "pkg/yj2014/skills/fenli.lua": "d5dd1dc2ca4b7093f32547e51c093fdcf47f8a63",
            "pkg/yj2014/skills/nos__faen.lua": "4e9ecb00100408924c8e5ab90301d0d09f58ed0d",
            "pkg/yj2014/skills/shibei.lua": "7d4f0f81d8bd1a62159ea239ade2f660df0711e8",
            "pkg/yj2014/skills/xianzhou.lua": "f652ad752a4507e745bd12e54a27393b937bdb46",
            "pkg/yj2015/skills/shizhi.lua": "f87cb8107e82e0b829f2ce8d454f34ae619c0ee7"
        }
    },
    "re_zishou": {
        "repo": "SP",
        "revision": "197491d683712336444cd5b76c8f09865e6934c9",
        "license": "94a9ed024d3859793618152ea559a168bbcbb5e2",
        "files": {
            "pkg/sp_re/skills/zishou.lua": "af32ef51a9332c0cd0ca796f0db238bdbe4f33aa"
        }
    },
    "qiaomeng": {
        "repo": "standard_ex",
        "revision": "23220132669228bc6a42d8b9ecc1753e3671d42e",
        "license": "818433ecc0e094a4db1023c68b33f24344643ad8",
        "files": {
            "pkg/general/skills/qiaomeng.lua": "bce7fc0eb3b9048b91a5c7e425cee63addf6db33"
        }
    },
    "derived_cards": {
        "repo": "gamemode",
        "revision": "e1fcc5570973d81077576591046858758fbb7b65",
        "license": "94a9ed024d3859793618152ea559a168bbcbb5e2",
        "files": {
            "pkg/derived_cards/init.lua": "9354ead42c59738fb9073c1432671060e6b3456a",
            "pkg/derived_cards/skills/daggar_in_smile.lua": "c2fd597326ca1f7b852bcc7c747ef6e05c2cf5fd",
            "pkg/derived_cards/skills/enemy_at_the_gates.lua": "10d56e73c51cb624bc0758c01fe96fc3175de52e",
            "pkg/derived_cards/skills/honey_trap.lua": "d83c389d2d9e8ada12b2ddfe2611bad05c686266",
            "pkg/derived_cards/skills/mobile__enemy_at_the_gates.lua": "0ef00f24705e9acc64df014784a39e689c84a808",
            "pkg/derived_cards/skills/peace_spell.lua": "4ee5e93c36c95109fba964d081331eed521e0fb7",
            "pkg/derived_cards/skills/raid_and_frontal_attack.lua": "5d47806b516264ff660c0ecf416a8a6eafa2ed58",
            "pkg/derived_cards/skills/redistribute.lua": "549196b6bf12df7dc3240e2d7d3c8c0bd19be0d7",
            "pkg/derived_cards/skills/shade.lua": "85aa9c7a8cd6ef6816d26f70ecefe5cbfc6ece8a",
            "pkg/derived_cards/skills/underhanding.lua": "7e0375e92103f41c8275c8864f3fb38ec73b997e"
        }
    },
    "kanpo": {
        "repo": "shzl",
        "revision": "20e0628108ab1a4f17f8f8b7694b5e36e8a01af5",
        "license": "94a9ed024d3859793618152ea559a168bbcbb5e2",
        "files": {
            "pkg/fire/skills/kanpo.lua": "ca14be323745a6f5a79fe5b9a4aca55f855e465c"
        }
    },
    "kunfen": {
        "repo": "SP",
        "revision": "197491d683712336444cd5b76c8f09865e6934c9",
        "license": "94a9ed024d3859793618152ea559a168bbcbb5e2",
        "files": {
            "pkg/sp_jsp/skills/kunfen.lua": "adc741e3669daa4d9f302c03674070fa8e2e91f1"
        }
    }
}


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def valid_url(url, expected):
    parsed = urlsplit(url)
    return (parsed.scheme == "https" and
            parsed.netloc in ("gitee.com", "raw.giteeusercontent.com") and
            parsed.path == urlsplit(expected).path)


class RawRedirect(HTTPRedirectHandler):
    """Follow Gitee's public raw-content redirect only for the requested path."""
    def __init__(self, expected):
        self.expected = expected

    def redirect_request(self, req, fp, code, msg, hdrs, newurl):
        require(valid_url(newurl, self.expected), "Unexpected redirect for " + self.expected)
        return super().redirect_request(req, fp, code, msg, hdrs, newurl)


def read_upstream(file, base):
    expected = base + file
    try:
        with build_opener(RawRedirect(expected)).open(expected, timeout=16) as response:
            require(response.status == 200 and valid_url(response.geturl(), expected),
                    "Unexpected source URL for " + file)
            require(response.headers.get_content_type() == "text/plain", "Not plain text: " + file)
            return response.read(MAX_SIZE + 1)
    except HTTPError as error:
        raise ValueError(f"HTTP {error.code} while reading {file}; stopped") from None
    except URLError as error:
        raise ValueError(f"Could not read {file}: {error.reason}") from None


def checked(data, oid, file):
    require(0 < len(data) <= MAX_SIZE and b"\0" not in data, "Invalid text size or content: " + file)
    data.decode("utf-8")
    digest = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
    require(digest == oid, "Git blob mismatch: " + file)
    return data


def protect(path):
    require(path.is_relative_to(ROOT), "Destination outside project")
    part = ROOT
    for name in path.relative_to(ROOT).parts:
        part = part / name
        require(not part.is_symlink() and not getattr(part, "is_junction", lambda: False)()
                and part.resolve() == part, "Unexpected link or junction under " + str(ROOT))
    return path


def store_new(path, data, fetch):
    protect(path)
    if path.exists():
        require(path.is_file() and path.stat().st_size == len(data) and path.read_bytes() == data,
                "Local difference, refusing overwrite: " + str(path.relative_to(ROOT)))
    else:
        require(fetch, "Missing file: " + str(path.relative_to(ROOT)))
        path.parent.mkdir(parents=True, exist_ok=True)
        protect(path)
        with path.open("xb") as handle:
            handle.write(data)


def source(file, oid, dest, fetch, base, pending=None):
    protect(dest)
    if dest.exists():
        require(dest.is_file() and dest.stat().st_size <= MAX_SIZE, "Invalid local file: " + file)
        return checked(dest.read_bytes(), oid, file)
    require(fetch, "Missing source: " + file)
    raw = checked(read_upstream(file, base), oid, file)
    if pending is None:
        store_new(dest, raw, fetch)
    else:
        pending[dest] = raw
    return raw


def check_directory(out, name, group):
    if "pkg/" + name + "/init.lua" not in group:
        return
    local = protect(out / "pkg" / name)
    expected = {out / k for k in group}
    actual = set(local.iterdir()) - {local / "skills"}
    actual.update(protect(local / "skills").iterdir())
    require(actual == expected, "Additional files in " + name + ", refusing to certify")


def audit(name, fetch, vendor=False):
    if name in PACKAGES:
        repo, revision, license_oid = "mobile", REV, LICENSE
        group = {"pkg/" + name + "/" + key: oid for key, oid in PACKAGES[name].items()}
    else:
        entry = DEPENDENCIES[name]
        repo, revision = entry["repo"], entry["revision"]
        license_oid, group = entry["license"], entry["files"]
    require(all((name == "mobile_util" and key == "mobile_util.lua") or re.fullmatch(r"pkg/[a-z0-9_]+/(init|skills/[a-z0-9_]+)\.lua", key)
                for key in group), "Unsafe pin")
    origin = "https://gitee.com/qsgs-fans/" + repo + ".git"
    base = origin.removesuffix(".git") + "/raw/" + revision + "/"
    out = STAGE / "packages" / repo
    locked = json.loads((ROOT / "vendor" / (repo + ".json")).read_text(encoding="utf-8"))
    require(locked["revision"] == revision and locked["origin"] == origin and
            locked["files"]["LICENSE"] == license_oid, "Base package does not match this audit")
    license_path = ROOT / "vendor" / "packages" / repo / "LICENSE"
    license_text = checked(protect(license_path).read_bytes(), license_oid, "LICENSE")
    require(b"GNU GENERAL PUBLIC LICENSE" in license_text[:128] and
            b"Version 3" in license_text[:128], "Expected GPL v3")
    if vendor:
        require(not fetch, "Vendor verification is read-only")
        for file, oid in group.items():
            require(locked["files"].get(file) == oid, "Absent or unpinned vendor file: " + file)
            source(file, oid, ROOT / "vendor" / "packages" / repo / file, False, base)
        check_directory(ROOT / "vendor" / "packages" / repo, name, group)
        print(f"{name}: vendor lock, license and {len(group)} unmodified Lua files verified.")
        return
    store_new(out / "LICENSE", license_text, fetch)
    files = {"LICENSE": license_oid}
    hashes = {"LICENSE": hashlib.sha256(license_text).hexdigest()}
    proof = {"origin": origin, "revision": revision, "package": name,
             "files": files, "sha256": hashes, "license": "GNU GPL v3 (LICENSE)"}
    if repo == "mobile":
        # Keep the full upstream entry outside the loadable package path.
        top = source("init.lua", ROOT_INIT, STAGE / "reference" / "init.lua", fetch, base)
        require(top.startswith(b"-- SPDX-License-Identifier: GPL-3.0-or-later") and
                (name == "mobile_util" or ('prefix.."' + name + '"').encode() in top), "Unverified license or registration")
        proof.update(license="GPL-3.0-or-later", reference={
            "path": "init.lua", "local": "reference/init.lua", "blob": ROOT_INIT,
            "sha256": hashlib.sha256(top).hexdigest()})
    # A rejected or incomplete request must not create a partial loadable package.
    pending = {}
    for index, (file, oid) in enumerate(group.items(), 1):
        data = source(file, oid, out / file, fetch, base, pending)
        files[file] = oid
        hashes[file] = hashlib.sha256(data).hexdigest()
        if index % 10 == 0:
            print(f"{name}: {index}/{len(group)} verified", flush=True)
    for dest, data in pending.items():
        store_new(dest, data, fetch)
    check_directory(out, name, group)
    store_new(STAGE / (name + ".json"), (json.dumps(proof, indent=2) + "\n").encode(), fetch)
    print(f"{name}: {len(group)} pinned Lua files and GPL license verified. No runtime installation.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", nargs="?", default="mobile_lxxh", choices=sorted(PACKAGES.keys() | DEPENDENCIES.keys()))
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--vendor", action="store_true",
                      help="Read-only check of installed files and vendor lock, without staging or network")
    mode.add_argument("--fetch", action="store_true",
                      help="Fetch only missing approved Lua text at the pinned revision")
    options = parser.parse_args()
    try:
        audit(options.package, options.fetch, options.vendor)
    except (OSError, ValueError, KeyError) as exc:
        parser.exit(1, f"Stopped: {exc}\n")
