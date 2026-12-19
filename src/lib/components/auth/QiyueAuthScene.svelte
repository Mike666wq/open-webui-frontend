<!--
	栖页 · 登录页外框山景装饰（纯 SVG 自绘，沿用 design-lab 与 Home 的深青山川/落日/山脊小屋/湖面构图）。
	仅作装饰：aria-hidden + pointer-events:none，不承载任何鉴权、表单或品牌标识。
	所有 SVG id 统一使用 qya 前缀，避免与 Home.svelte 的 qy* 精灵冲突。
-->
<div class="qy-auth-scene" aria-hidden="true">
	<svg
		class="qy-auth-scene-svg"
		viewBox="0 0 1000 1000"
		preserveAspectRatio="xMidYMid slice"
		focusable="false"
	>
		<defs>
			<linearGradient id="qyaSkyGrad" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#032024" />
				<stop offset=".24" stop-color="#0a383a" />
				<stop offset=".40" stop-color="#1d5b56" />
				<stop offset=".48" stop-color="#6f7061" />
				<stop offset=".535" stop-color="#d58f66" />
				<stop offset=".575" stop-color="#f1b77f" />
				<stop offset=".60" stop-color="#324c46" />
				<stop offset="1" stop-color="#062a2c" />
			</linearGradient>
			<radialGradient id="qyaSunGlow" cx=".5" cy=".5" r=".5">
				<stop offset="0" stop-color="#ffe4b4" stop-opacity=".98" />
				<stop offset=".28" stop-color="#ffc082" stop-opacity=".6" />
				<stop offset=".58" stop-color="#e98858" stop-opacity=".22" />
				<stop offset="1" stop-color="#e98858" stop-opacity="0" />
			</radialGradient>
			<linearGradient id="qyaSunDisc" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#fff1cc" />
				<stop offset=".6" stop-color="#ffd08e" />
				<stop offset="1" stop-color="#f19a60" />
			</linearGradient>
			<linearGradient id="qyaCloudWarm" x1="0" y1="0" x2="1" y2="0">
				<stop offset="0" stop-color="#ffdda8" stop-opacity=".25" />
				<stop offset=".35" stop-color="#ffd49c" stop-opacity=".82" />
				<stop offset=".7" stop-color="#ef9f72" stop-opacity=".65" />
				<stop offset="1" stop-color="#dd8764" stop-opacity=".12" />
			</linearGradient>
			<linearGradient id="qyaRidgeFar" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#3d7d73" />
				<stop offset=".55" stop-color="#25605b" />
				<stop offset="1" stop-color="#174a49" />
			</linearGradient>
			<linearGradient id="qyaRidgeMid1" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#22605a" />
				<stop offset=".6" stop-color="#134744" />
				<stop offset="1" stop-color="#0b3637" />
			</linearGradient>
			<linearGradient id="qyaRidgeMain" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#104543" />
				<stop offset=".55" stop-color="#0a3435" />
				<stop offset="1" stop-color="#062629" />
			</linearGradient>
			<linearGradient id="qyaLakeGrad" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#124b49" />
				<stop offset=".34" stop-color="#0a3536" />
				<stop offset="1" stop-color="#031b1e" />
			</linearGradient>
			<linearGradient id="qyaFgGrad" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#052225" />
				<stop offset="1" stop-color="#021315" />
			</linearGradient>
			<linearGradient id="qyaMistFill" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#d4ebde" stop-opacity="0" />
				<stop offset=".5" stop-color="#d4ebde" stop-opacity=".58" />
				<stop offset="1" stop-color="#d4ebde" stop-opacity="0" />
			</linearGradient>
			<linearGradient id="qyaWaterMist" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#cfe8dc" stop-opacity="0" />
				<stop offset=".5" stop-color="#cfe8dc" stop-opacity=".46" />
				<stop offset="1" stop-color="#cfe8dc" stop-opacity="0" />
			</linearGradient>
			<radialGradient id="qyaWindowGlow" cx=".5" cy=".5" r=".5">
				<stop offset="0" stop-color="#ffd58c" stop-opacity=".95" />
				<stop offset=".45" stop-color="#ffb15c" stop-opacity=".38" />
				<stop offset="1" stop-color="#ffb15c" stop-opacity="0" />
			</radialGradient>
			<radialGradient id="qyaVignette" cx=".5" cy=".42" r=".76">
				<stop offset="0" stop-color="#010d0f" stop-opacity="0" />
				<stop offset=".62" stop-color="#010d0f" stop-opacity="0" />
				<stop offset="1" stop-color="#010d0f" stop-opacity=".6" />
			</radialGradient>
			<filter id="qyaSoftBlur" x="-30%" y="-60%" width="160%" height="220%">
				<feGaussianBlur stdDeviation="6" />
			</filter>
			<filter id="qyaGrain" x="0" y="0" width="100%" height="100%">
				<feTurbulence type="fractalNoise" baseFrequency=".82" numOctaves="2" stitchTiles="stitch" />
				<feColorMatrix type="saturate" values="0" />
			</filter>
			<g id="qyaPineShape">
				<path
					d="M0 -76 L-13 -50 L-6 -50 L-20 -24 L-9 -24 L-25 2 L25 2 L9 -24 L20 -24 L6 -50 L13 -50 Z"
				/>
				<rect x="-2.4" y="2" width="4.8" height="10" rx="1" />
			</g>
		</defs>

		<rect width="1000" height="1000" fill="url(#qyaSkyGrad)" />
		<circle cx="620" cy="336" r="440" fill="url(#qyaSunGlow)" />

		<!-- 星屑与微光 -->
		<g fill="#f8ecd4">
			<circle cx="46" cy="66" r="1.3" opacity=".62" />
			<circle cx="108" cy="32" r="1" opacity=".44" />
			<circle cx="164" cy="118" r="1.5" opacity=".52" />
			<circle cx="226" cy="58" r="1" opacity=".42" />
			<circle cx="292" cy="156" r="1.2" opacity=".36" />
			<circle cx="354" cy="86" r="1.4" opacity=".5" />
			<circle cx="426" cy="42" r="1" opacity=".5" />
			<circle cx="498" cy="122" r="1.1" opacity=".32" />
			<circle cx="788" cy="54" r="1.3" opacity=".52" />
			<circle cx="846" cy="108" r="1.5" opacity=".46" />
			<circle cx="912" cy="44" r="1" opacity=".5" />
			<circle cx="958" cy="150" r="1.2" opacity=".38" />
			<circle cx="878" cy="214" r="1" opacity=".32" />
			<circle cx="760" cy="168" r="1" opacity=".3" />
			<circle cx="140" cy="196" r="1" opacity=".36" />
			<circle cx="390" cy="206" r="1.1" opacity=".28" />
		</g>
		<g stroke="#f8ecd4" stroke-width="1" stroke-linecap="round" opacity=".5">
			<path d="M744 122h8M748 118v8" />
			<path d="M198 72h6M201 69v6" />
			<path d="M892 180h6M895 177v6" />
		</g>

		<!-- 落日与光晕 -->
		<g>
			<circle cx="620" cy="332" r="178" fill="none" stroke="#ffe2b5" stroke-opacity=".09" stroke-width="1" />
			<circle cx="620" cy="332" r="136" fill="none" stroke="#ffe2b5" stroke-opacity=".17" stroke-width="1" />
			<circle
				cx="620"
				cy="332"
				r="99"
				fill="none"
				stroke="#ffe2b5"
				stroke-opacity=".3"
				stroke-width="1.2"
				stroke-dasharray="2 10"
			/>
			<circle cx="620" cy="332" r="78" fill="url(#qyaSunDisc)" />
		</g>

		<!-- 晚霞与流云 -->
		<g class="qya-cloud">
			<path
				d="M-20 212 C 76 194, 172 214, 286 196 C 244 220, 148 226, -20 222 Z"
				fill="#a9c9bb"
				opacity=".14"
			/>
			<path
				d="M690 196 C 780 180, 880 198, 1010 182 L 1010 210 C 890 220, 780 210, 690 196 Z"
				fill="#9cc0b3"
				opacity=".12"
			/>
		</g>
		<g class="qya-cloud is-slow">
			<path
				d="M452 254 C 510 240, 566 252, 630 240 C 686 230, 736 246, 796 236 C 750 260, 682 262, 620 268 C 560 274, 502 268, 452 254 Z"
				fill="#ffd6a0"
				opacity=".28"
			/>
			<path
				d="M300 286 C 376 268, 442 282, 516 270 C 470 294, 380 298, 300 286 Z"
				fill="#f4b784"
				opacity=".2"
			/>
		</g>
		<g class="qya-cloud">
			<path
				d="M252 396 C 344 376, 420 394, 500 382 C 578 370, 648 392, 736 378 C 812 366, 882 384, 968 374 C 902 404, 816 400, 732 410 C 618 422, 524 406, 432 414 C 364 420, 304 412, 252 396 Z"
				fill="url(#qyaCloudWarm)"
			/>
			<path
				d="M330 392 C 414 380, 478 390, 552 384 C 620 378, 680 388, 748 384"
				fill="none"
				stroke="#ffe7bf"
				stroke-width="2.2"
				stroke-linecap="round"
				opacity=".42"
			/>
			<path
				d="M108 326 C 190 306, 268 322, 352 310 C 402 302, 438 316, 488 312 C 438 332, 362 330, 294 336 C 220 342, 158 338, 108 326 Z"
				fill="#0c393b"
				opacity=".64"
			/>
			<path
				d="M560 438 C 640 426, 720 440, 810 430 C 870 424, 916 432, 966 428 C 900 448, 810 444, 726 450 C 654 456, 600 452, 560 438 Z"
				fill="#f6bd88"
				opacity=".38"
			/>
		</g>
		<!-- 飞鸟 -->
		<g
			fill="none"
			stroke="#0b3233"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
			opacity=".8"
		>
			<path d="M482 238 q 8 -8 15 0 q 7 -8 15 0" />
			<path d="M522 262 q 6 -6 11 0 q 5 -6 11 0" />
			<path d="M448 274 q 5 -5 9 0 q 4 -5 9 0" />
		</g>

		<!-- 远山 -->
		<path
			d="M-60 566 C 10 534, 62 492, 128 470 C 182 452, 214 474, 262 470 C 318 465, 346 430, 400 432 C 452 434, 482 468, 536 460 C 594 452, 624 412, 692 410 C 752 408, 792 448, 854 448 C 922 448, 984 422, 1060 442 L 1060 730 L -60 730 Z"
			fill="url(#qyaRidgeFar)"
		/>
		<path
			d="M-60 566 C 10 534, 62 492, 128 470 C 182 452, 214 474, 262 470 C 318 465, 346 430, 400 432 C 452 434, 482 468, 536 460 C 594 452, 624 412, 692 410 C 752 408, 792 448, 854 448 C 922 448, 984 422, 1060 442"
			fill="none"
			stroke="#ffd7a0"
			stroke-opacity=".36"
			stroke-width="1.8"
		/>
		<path
			d="M310 492 C 352 480, 380 452, 410 452 C 446 452, 474 478, 512 482 M594 476 C 632 464, 664 436, 696 438 C 730 440, 760 462, 792 470"
			fill="none"
			stroke="#c4e6d6"
			stroke-opacity=".13"
			stroke-width="1.2"
		/>

		<!-- 第一道山岚 -->
		<path
			class="qya-mist"
			d="M-40 566 C 110 548, 220 572, 350 560 C 480 548, 610 570, 740 558 C 850 548, 950 562, 1040 554 L 1040 596 C 920 606, 800 590, 680 602 C 540 616, 420 594, 300 604 C 180 614, 70 598, -40 608 Z"
			fill="url(#qyaMistFill)"
			filter="url(#qyaSoftBlur)"
			opacity=".42"
		/>

		<!-- 中远山 -->
		<path
			d="M-60 630 C 20 604, 72 566, 138 554 C 202 542, 246 566, 306 560 C 364 554, 404 520, 466 524 C 526 528, 560 566, 628 560 C 700 554, 748 526, 816 532 C 880 538, 948 566, 1060 552 L 1060 770 L -60 770 Z"
			fill="url(#qyaRidgeMid1)"
		/>
		<path
			d="M-60 630 C 20 604, 72 566, 138 554 C 202 542, 246 566, 306 560 C 364 554, 404 520, 466 524 C 526 528, 560 566, 628 560 C 700 554, 748 526, 816 532 C 880 538, 948 566, 1060 552"
			fill="none"
			stroke="#ffd39a"
			stroke-opacity=".25"
			stroke-width="1.5"
		/>
		<path
			d="M432 548 C 462 540, 486 536, 508 548 C 528 558, 548 562, 570 566 M690 574 C 726 558, 756 548, 786 552"
			fill="none"
			stroke="#b7e0d1"
			stroke-opacity=".12"
			stroke-width="1.2"
		/>
		<use href="#qyaPineShape" transform="translate(498 533) scale(.32)" fill="#1b5552" />
		<use href="#qyaPineShape" transform="translate(518 538) scale(.42)" fill="#164c4a" />
		<use href="#qyaPineShape" transform="translate(540 545) scale(.28)" fill="#1b5552" />

		<!-- 第二道山岚 -->
		<path
			class="qya-mist is-slow"
			d="M-40 598 C 120 584, 240 608, 390 596 C 540 584, 680 608, 830 596 C 920 588, 990 600, 1040 594 L 1040 630 C 930 640, 820 626, 690 636 C 540 648, 400 628, 260 638 C 150 646, 50 632, -40 640 Z"
			fill="url(#qyaMistFill)"
			filter="url(#qyaSoftBlur)"
			opacity=".36"
		/>

		<!-- 近处主山脊与小屋 -->
		<path
			d="M-60 670 C 30 644, 100 604, 186 594 C 262 586, 314 610, 380 604 C 438 598, 480 578, 548 586 C 628 596, 694 642, 778 648 C 862 654, 940 624, 1060 634 L 1060 790 L -60 790 Z"
			fill="url(#qyaRidgeMain)"
		/>
		<path
			d="M-60 670 C 30 644, 100 604, 186 594 C 262 586, 314 610, 380 604 C 438 598, 480 578, 548 586 C 628 596, 694 642, 778 648 C 862 654, 940 624, 1060 634"
			fill="none"
			stroke="#ffd39a"
			stroke-opacity=".22"
			stroke-width="1.5"
		/>
		<path
			d="M566 608 C 610 620, 650 642, 690 660 M148 654 C 190 636, 230 622, 272 616"
			fill="none"
			stroke="#9fcbbd"
			stroke-opacity=".1"
			stroke-width="1.2"
		/>

		<!-- 山脊松林 -->
		<g>
			<use href="#qyaPineShape" transform="translate(204 606) scale(.46)" fill="#082f31" />
			<use href="#qyaPineShape" transform="translate(228 602) scale(.7)" fill="#072c2e" />
			<use href="#qyaPineShape" transform="translate(258 600) scale(.5)" fill="#082f31" />
			<use href="#qyaPineShape" transform="translate(304 603) scale(.64)" fill="#072c2e" />
			<use href="#qyaPineShape" transform="translate(326 608) scale(.42)" fill="#082f31" />
			<use href="#qyaPineShape" transform="translate(436 605) scale(.52)" fill="#072c2e" />
			<use href="#qyaPineShape" transform="translate(457 611) scale(.72)" fill="#082f31" />
			<use href="#qyaPineShape" transform="translate(482 618) scale(.46)" fill="#072c2e" />
			<use href="#qyaPineShape" transform="translate(512 623) scale(.58)" fill="#082f31" />
			<use href="#qyaPineShape" transform="translate(548 626) scale(.36)" fill="#082f31" />
			<use href="#qyaPineShape" transform="translate(150 620) scale(.4)" fill="#082f31" />
		</g>

		<!-- 山脊小屋 -->
		<g>
			<circle cx="381" cy="591" r="38" fill="url(#qyaWindowGlow)" />
			<path
				d="M397 552 C 404 538, 389 528, 397 512 C 405 498, 392 488, 398 472 C 402 462, 395 454, 398 446"
				fill="none"
				stroke="#f6dfc2"
				stroke-width="2.6"
				stroke-linecap="round"
				opacity=".3"
				filter="url(#qyaSoftBlur)"
			/>
			<rect x="393" y="553" width="7" height="17" rx="1" fill="#0a3536" />
			<rect x="358" y="578" width="46" height="25" rx="1.5" fill="#0a3334" />
			<path
				d="M350 580 L 381 555 L 412 580 Z"
				fill="#0c3939"
				stroke="#e9bf8c"
				stroke-opacity=".38"
				stroke-width="1.2"
				stroke-linejoin="round"
			/>
			<rect x="374" y="586" width="12" height="11" rx="1.5" fill="#ffc873" />
			<rect x="379.5" y="586" width="1.2" height="11" fill="#9a4b26" opacity=".6" />
			<rect x="392" y="588" width="7" height="15" rx="1" fill="#052426" />
			<path
				d="M414 603h30 M420 594v9 M429 594v9 M438 594v9"
				fill="none"
				stroke="#e7bd8a"
				stroke-width="1.3"
				stroke-linecap="round"
				opacity=".5"
			/>
			<path
				d="M366 604 C 398 620, 436 644, 462 674 C 477 692, 492 706, 520 709"
				fill="none"
				stroke="#f0c486"
				stroke-width="1.6"
				stroke-linecap="round"
				stroke-dasharray="1 7"
				opacity=".4"
			/>
		</g>

		<!-- 湖面 -->
		<rect x="0" y="703" width="1000" height="310" fill="url(#qyaLakeGrad)" />
		<path
			d="M0 705 C 140 701, 260 707, 400 704 C 560 701, 720 707, 1000 703 L 1000 714 L 0 714 Z"
			fill="#0a3435"
			opacity=".72"
		/>
		<path
			d="M40 708 C 220 705, 360 709, 540 706 C 690 704, 820 708, 960 705"
			fill="none"
			stroke="#cbe5d7"
			stroke-opacity=".22"
			stroke-width="1.2"
		/>
		<path
			d="M140 714 C 210 714, 250 730, 318 718 C 370 730, 430 724, 500 738 C 560 748, 640 732, 710 742 C 770 750, 840 734, 900 728 L 900 724 L 140 714 Z"
			fill="#052729"
			opacity=".32"
		/>

		<!-- 落日倒影 -->
		<g fill="#ffd18c">
			<rect x="577" y="718" width="86" height="4" rx="2" opacity=".58" />
			<rect x="586" y="731" width="68" height="3.5" rx="1.75" opacity=".5" />
			<rect x="570" y="746" width="100" height="3.5" rx="1.75" opacity=".34" />
			<rect x="592" y="764" width="56" height="3.5" rx="1.75" opacity=".5" />
			<rect x="579" y="784" width="82" height="3.5" rx="1.75" opacity=".32" />
			<rect x="598" y="807" width="45" height="3" rx="1.5" opacity=".4" />
			<rect x="586" y="834" width="68" height="3" rx="1.5" opacity=".25" />
			<rect x="602" y="866" width="36" height="3" rx="1.5" opacity=".28" />
			<rect x="594" y="902" width="50" height="3" rx="1.5" opacity=".18" />
			<rect x="606" y="942" width="26" height="2.5" rx="1.25" opacity=".15" />
		</g>
		<g stroke="#ffd699" stroke-linecap="round" opacity=".42">
			<path
				d="M530 726h24 M686 740h30 M548 772h18 M670 796h26 M560 852h16 M662 880h20"
				stroke-width="2"
			/>
		</g>

		<!-- 湖面细纹 -->
		<g fill="none" stroke="#9bc8b8" stroke-linecap="round">
			<path d="M48 754 C 136 749, 210 758, 302 753" stroke-width="1.3" opacity=".15" />
			<path d="M356 792 C 428 787, 492 796, 560 791" stroke-width="1.2" opacity=".12" />
			<path d="M706 762 C 786 757, 858 766, 944 761" stroke-width="1.3" opacity=".13" />
			<path d="M74 834 C 142 829, 204 838, 280 833" stroke-width="1.2" opacity=".1" />
			<path d="M690 842 C 764 837, 828 846, 910 841" stroke-width="1.2" opacity=".1" />
			<path d="M402 846 C 452 842, 502 848, 552 844" stroke-width="1.1" opacity=".09" />
		</g>

		<!-- 小栈桥 -->
		<g>
			<path d="M500 712 L 566 707 L 569 713 L 503 719 Z" fill="#1d3f3c" />
			<path d="M508 718v12 M536 715v12 M560 712v12" stroke="#18332f" stroke-width="2.6" stroke-linecap="round" />
			<path d="M562 709v-16" stroke="#0a2a2a" stroke-width="2.2" stroke-linecap="round" />
			<circle cx="562" cy="691" r="3.2" fill="#ffcf87" />
			<circle cx="562" cy="691" r="10" fill="url(#qyaWindowGlow)" opacity=".7" />
		</g>

		<!-- 湖面薄雾 -->
		<path
			class="qya-mist is-slow"
			d="M-20 726 C 120 716, 240 730, 360 722 C 500 712, 620 728, 760 720 C 850 715, 930 724, 1020 718 L 1020 738 C 920 746, 830 736, 740 742 C 600 750, 480 736, 350 744 C 220 752, 110 740, -20 746 Z"
			fill="url(#qyaWaterMist)"
			filter="url(#qyaSoftBlur)"
			opacity=".5"
		/>

		<!-- 小舟与提灯的人 -->
		<g>
			<ellipse cx="258" cy="816" rx="42" ry="10" fill="#031b1e" opacity=".45" filter="url(#qyaSoftBlur)" />
			<path d="M218 806 C 242 822 274 822 296 806 C 274 812 240 812 218 806 Z" fill="#06282a" />
			<path
				d="M216 804 C 242 814 274 814 298 804"
				fill="none"
				stroke="#ecc087"
				stroke-width="1.5"
				stroke-linecap="round"
				opacity=".55"
			/>
			<path d="M244 804 C 243 792 250 786 257 786 C 264 786 268 793 267 804 Z" fill="#052326" />
			<path
				d="M238 788 L 257 776 L 276 788 Z"
				fill="#174b47"
				stroke="#d3ae79"
				stroke-opacity=".45"
				stroke-width="1.1"
				stroke-linejoin="round"
			/>
			<path d="M270 803 L 274 774" stroke="#062628" stroke-width="1.8" stroke-linecap="round" />
			<circle cx="274" cy="771" r="3.2" fill="#ffd18a" />
			<circle cx="274" cy="771" r="11" fill="url(#qyaWindowGlow)" opacity=".8" />
			<g fill="#ffd18c" opacity=".48">
				<rect x="266" y="822" width="18" height="2.6" rx="1.3" />
				<rect x="270" y="830" width="12" height="2.2" rx="1.1" opacity=".7" />
				<rect x="262" y="838" width="24" height="2.4" rx="1.2" opacity=".4" />
			</g>
		</g>

		<!-- 萤火与微光 -->
		<g fill="#ffd28d">
			<circle class="qya-firefly" cx="332" cy="612" r="2.1" opacity=".8" />
			<circle class="qya-firefly is-b" cx="462" cy="582" r="1.8" opacity=".7" />
			<circle class="qya-firefly" cx="286" cy="692" r="1.8" opacity=".65" />
			<circle class="qya-firefly is-b" cx="516" cy="742" r="1.6" opacity=".55" />
			<circle class="qya-firefly" cx="202" cy="764" r="1.6" opacity=".5" />
		</g>

		<!-- 前景崖岸与松影 -->
		<path
			d="M-40 858 C 48 838, 128 848, 208 880 C 272 906, 324 942, 390 1010 L -40 1010 Z"
			fill="url(#qyaFgGrad)"
		/>
		<path
			d="M-40 858 C 48 838, 128 848, 208 880 C 252 897, 286 918, 318 945"
			fill="none"
			stroke="#8bbbad"
			stroke-opacity=".22"
			stroke-width="1.4"
		/>
		<path
			d="M1040 848 C 958 858, 892 886, 842 940 C 820 964, 800 990, 786 1010 L 1040 1010 Z"
			fill="url(#qyaFgGrad)"
		/>
		<g>
			<use
				href="#qyaPineShape"
				transform="translate(64 952) scale(1.95)"
				fill="#031a1d"
				stroke="#2f6962"
				stroke-opacity=".22"
				stroke-width="1"
			/>
			<use
				href="#qyaPineShape"
				transform="translate(122 942) scale(1.68)"
				fill="#031a1d"
				stroke="#2f6962"
				stroke-opacity=".22"
				stroke-width="1"
			/>
			<use
				href="#qyaPineShape"
				transform="translate(180 924) scale(1.36)"
				fill="#042023"
				stroke="#2f6962"
				stroke-opacity=".2"
				stroke-width="1"
			/>
			<use
				href="#qyaPineShape"
				transform="translate(228 942) scale(.86)"
				fill="#042023"
				stroke="#2f6962"
				stroke-opacity=".2"
				stroke-width="1"
			/>
			<use
				href="#qyaPineShape"
				transform="translate(920 904) scale(1.46)"
				fill="#031a1d"
				stroke="#2f6962"
				stroke-opacity=".22"
				stroke-width="1"
			/>
			<use
				href="#qyaPineShape"
				transform="translate(970 930) scale(1.8)"
				fill="#031a1d"
				stroke="#2f6962"
				stroke-opacity=".22"
				stroke-width="1"
			/>
			<use
				href="#qyaPineShape"
				transform="translate(858 956) scale(.92)"
				fill="#042023"
				stroke="#2f6962"
				stroke-opacity=".2"
				stroke-width="1"
			/>
		</g>
		<g fill="none" stroke="#0a3234" stroke-width="2" stroke-linecap="round" opacity=".9">
			<path
				d="M282 944 C 280 930 284 920 292 910 M288 946 C 292 934 300 926 310 922 M278 950 C 272 940 270 932 272 922"
			/>
		</g>

		<!-- 纸感颗粒与暗角 -->
		<rect
			width="1000"
			height="1000"
			filter="url(#qyaGrain)"
			opacity=".2"
			style="mix-blend-mode:soft-light"
		/>
		<rect width="1000" height="1000" fill="url(#qyaVignette)" />
	</svg>
</div>
