// Generated from the dumped fragment programs; see cameraFx.test.ts for the pins that keep it equal to them.
export interface FxProgramSpec {
    uniforms: readonly string[];
    second: boolean;
    out: readonly [string, string, string, string];
    body: string;
}

export const FX_PROGRAMS = {
    chaos: {
        uniforms: [
            "uAddColor2_x",
            "uAddColor2_y",
            "uAddColor2_z",
            "uAddColor_x",
            "uAddColor_y",
            "uAddColor_z",
            "uChaosAlpha",
            "uChaosAlpha2",
            "uChaosOffset2_w",
            "uChaosOffset2_z",
            "uChaosOffset_w",
            "uChaosOffset_x",
            "uChaosOffset_y",
            "uChaosOffset_z",
            "uMaskCenter_x",
            "uMaskCenter_y",
            "uMaskRadius",
            "uOffsetIntensity",
            "uPhase",
            "uRcpMaskSmoothness",
            "uTime_y",
            "uWeight",
        ],
        second: false,
        out: ["t96", "t97", "t98", "ts2.w"],
        body: `float t1 = B(ux + (-uMaskCenter_x));
float t2 = B(uy + (-uMaskCenter_y));
float t3 = B(t1 * t1);
float t4 = B(t2 * t2);
float t5 = B(t3 + t4);
float t6 = B(sqrt(t5));
float t7 = B(t6 + (-uMaskRadius));
float t8 = uRcpMaskSmoothness;
float t9 = B(t8 * t7);
float t10 = B(min(max(t9, 0.0), 1.0));
float t11 = B(t10 * -2.0);
float t12 = B(t11 + 3.0);
float t13 = B(t10 * t10);
float t14 = B((-t12) * t13);
float t15 = B(t14 + 1.0);
float t16 = B(max(t15, 0.0));
float t17 = B((-t16) + 1.0);
float t18 = B(t17 * uWeight);
float t19 = B(t18 * uOffsetIntensity);
float t20 = B(t18 * uChaosAlpha2);
float t21 = uTrig.x;
float t22 = uTrig.y;
float t23 = B(t21 * uChaosOffset_w);
float t24 = B(t21 * uChaosOffset_z);
float t25 = B(uChaosOffset_z * t22);
float t26 = B(t25 + (-t23));
float t27 = B(uChaosOffset_w * t22);
float t28 = B(t27 + t24);
float t29 = B(ux * uChaosOffset_x);
float t30 = B(uy * uChaosOffset_y);
float t31 = B(t26 * t19);
float t32 = B(t28 * t19);
float t33 = B(t31 + t29);
float t34 = B(t32 + t30);
vec4 ts1 = sampleA(vec2(t33, t34));
float t35 = B(ts1.x * 0.298999995);
float t36 = B(ts1.y * 0.587000012);
float t37 = B(t35 + t36);
float t38 = B(ts1.z * 0.114);
float t39 = B(t37 + t38);
float t40 = B(uAddColor_x * 0.298999995);
float t41 = B(uAddColor_y * 0.587000012);
float t42 = B(t40 + t41);
float t43 = B(uAddColor_z * 0.114);
float t44 = B(t42 + t43);
bool t45 = t44 < t39;
float t46 = t45 ? ts1.x : uAddColor_x;
float t47 = t45 ? ts1.y : uAddColor_y;
float t48 = t45 ? ts1.z : uAddColor_z;
float t49 = B(t18 * uChaosAlpha);
float t50 = B((-uChaosAlpha) * t18);
float t51 = B(t50 + 1.0);
float t52 = B((-uChaosAlpha2) * t18);
float t53 = B(t52 + 1.0);
vec4 ts2 = sampleA(vec2(ux, uy));
float t54 = B(t51 * ts2.x);
float t55 = B(t51 * ts2.y);
float t56 = B(t51 * ts2.z);
float t57 = B(t46 * t49);
float t58 = B(t47 * t49);
float t59 = B(t48 * t49);
float t60 = B(t57 + t54);
float t61 = B(t58 + t55);
float t62 = B(t59 + t56);
float t63 = B(t53 * t60);
float t64 = B(t53 * t61);
float t65 = B(t53 * t62);
float t66 = B(uTime_y + uPhase);
float t67 = uTrig.z;
float t68 = uTrig.w;
float t69 = B(t67 * uChaosOffset2_w);
float t70 = B(t67 * uChaosOffset2_z);
float t71 = B(uChaosOffset2_z * t68);
float t72 = B(t71 + (-t69));
float t73 = B(uChaosOffset2_w * t68);
float t74 = B(t73 + t70);
float t75 = B(t72 * t19);
float t76 = B(t74 * t19);
float t77 = B(t75 + t29);
float t78 = B(t76 + t30);
vec4 ts3 = sampleA(vec2(t77, t78));
float t79 = B(ts3.x * 0.298999995);
float t80 = B(ts3.y * 0.587000012);
float t81 = B(t79 + t80);
float t82 = B(ts3.z * 0.114);
float t83 = B(t81 + t82);
float t84 = B(uAddColor2_x * 0.298999995);
float t85 = B(uAddColor2_y * 0.587000012);
float t86 = B(t84 + t85);
float t87 = B(uAddColor2_z * 0.114);
float t88 = B(t86 + t87);
bool t89 = t88 < t83;
float t90 = t89 ? ts3.x : uAddColor2_x;
float t91 = t89 ? ts3.y : uAddColor2_y;
float t92 = t89 ? ts3.z : uAddColor2_z;
float t93 = B(t90 * t20);
float t94 = B(t91 * t20);
float t95 = B(t92 * t20);
float t96 = B(t93 + t63);
float t97 = B(t94 + t64);
float t98 = B(t95 + t65);`,
    },
    chaosBlurX: {
        uniforms: ["uBlurSize", "uMainTex_TexelSize_x", "uMainTex_TexelSize_y", "uMaskCenter_x", "uMaskCenter_y", "uMaskRadius", "uRcpMaskSmoothness"],
        second: false,
        out: ["t110", "t111", "t112", "t113"],
        body: `float t1 = B(ux + (-uMaskCenter_x));
float t2 = B(uy + (-uMaskCenter_y));
float t3 = B(t1 * t1);
float t4 = B(t2 * t2);
float t5 = B(t3 + t4);
float t6 = B(sqrt(t5));
float t7 = B(t6 + (-uMaskRadius));
float t8 = uRcpMaskSmoothness;
float t9 = B(t8 * t7);
float t10 = B(min(max(t9, 0.0), 1.0));
float t11 = B(t10 * -2.0);
float t12 = B(t11 + 3.0);
float t13 = B(t10 * t10);
float t14 = B((-t12) * t13);
float t15 = B(t14 + 1.0);
float t16 = B(max(t15, 0.0));
float t17 = B((-t16) + 1.0);
float t18 = B(1.0 * uMainTex_TexelSize_x);
float t19 = B(uBlurSize * uMainTex_TexelSize_y);
float t20 = B(uBlurSize * t18);
float t21 = B(0.0 * t19);
float t22 = B(t20 * t17);
float t23 = B(t21 * t17);
float t24 = B(t22 + ux);
float t25 = B(t23 + uy);
vec4 ts1 = sampleA(vec2(t24, t25));
float t26 = B(ts1.x * 0.194594607);
float t27 = B(ts1.y * 0.194594607);
float t28 = B(ts1.z * 0.194594607);
float t29 = B(ts1.w * 0.194594607);
vec4 ts2 = sampleA(vec2(ux, uy));
float t30 = B(ts2.x * 0.227026999);
float t31 = B(ts2.y * 0.227026999);
float t32 = B(ts2.z * 0.227026999);
float t33 = B(ts2.w * 0.227026999);
float t34 = B(t30 + t26);
float t35 = B(t31 + t27);
float t36 = B(t32 + t28);
float t37 = B(t33 + t29);
float t38 = B((-t20) * t17);
float t39 = B((-t21) * t17);
float t40 = B(t38 + ux);
float t41 = B(t39 + uy);
float t42 = B(t17 * t20);
vec4 ts3 = sampleA(vec2(t40, t41));
float t43 = B(ts3.x * 0.194594607);
float t44 = B(ts3.y * 0.194594607);
float t45 = B(ts3.z * 0.194594607);
float t46 = B(ts3.w * 0.194594607);
float t47 = B(t43 + t34);
float t48 = B(t44 + t35);
float t49 = B(t45 + t36);
float t50 = B(t46 + t37);
float t51 = B(t42 * 2.0);
float t52 = B(t42 * 3.0);
float t53 = B(t42 * 4.0);
float t54 = B(t51 + ux);
float t55 = B(0.0 + uy);
float t56 = B(t52 + ux);
float t57 = B(0.0 + uy);
float t58 = B((-t51) + ux);
float t59 = B(-0.0 + uy);
float t60 = B((-t52) + ux);
float t61 = B(-0.0 + uy);
vec4 ts4 = sampleA(vec2(t54, t55));
vec4 ts5 = sampleA(vec2(t56, t57));
float t62 = B(ts4.x * 0.121621601);
float t63 = B(ts4.y * 0.121621601);
float t64 = B(ts4.z * 0.121621601);
float t65 = B(ts4.w * 0.121621601);
float t66 = B(t62 + t47);
float t67 = B(t63 + t48);
float t68 = B(t64 + t49);
float t69 = B(t65 + t50);
vec4 ts6 = sampleA(vec2(t58, t59));
vec4 ts7 = sampleA(vec2(t60, t61));
float t70 = B(ts6.x * 0.121621601);
float t71 = B(ts6.y * 0.121621601);
float t72 = B(ts6.z * 0.121621601);
float t73 = B(ts6.w * 0.121621601);
float t74 = B(t70 + t66);
float t75 = B(t71 + t67);
float t76 = B(t72 + t68);
float t77 = B(t73 + t69);
float t78 = B(ts5.x * 0.0540539995);
float t79 = B(ts5.y * 0.0540539995);
float t80 = B(ts5.z * 0.0540539995);
float t81 = B(ts5.w * 0.0540539995);
float t82 = B(t78 + t74);
float t83 = B(t79 + t75);
float t84 = B(t80 + t76);
float t85 = B(t81 + t77);
float t86 = B(ts7.x * 0.0540539995);
float t87 = B(ts7.y * 0.0540539995);
float t88 = B(ts7.z * 0.0540539995);
float t89 = B(ts7.w * 0.0540539995);
float t90 = B(t86 + t82);
float t91 = B(t87 + t83);
float t92 = B(t88 + t84);
float t93 = B(t89 + t85);
float t94 = B(t53 + ux);
float t95 = B(0.0 + uy);
float t96 = B((-t53) + ux);
float t97 = B(-0.0 + uy);
vec4 ts8 = sampleA(vec2(t96, t97));
vec4 ts9 = sampleA(vec2(t94, t95));
float t98 = B(ts9.x * 0.0162160005);
float t99 = B(ts9.y * 0.0162160005);
float t100 = B(ts9.z * 0.0162160005);
float t101 = B(ts9.w * 0.0162160005);
float t102 = B(t98 + t90);
float t103 = B(t99 + t91);
float t104 = B(t100 + t92);
float t105 = B(t101 + t93);
float t106 = B(ts8.x * 0.0162160005);
float t107 = B(ts8.y * 0.0162160005);
float t108 = B(ts8.z * 0.0162160005);
float t109 = B(ts8.w * 0.0162160005);
float t110 = B(t106 + t102);
float t111 = B(t107 + t103);
float t112 = B(t108 + t104);
float t113 = B(t109 + t105);`,
    },
    chaosBlurY: {
        uniforms: ["uBlurSize", "uMainTex_TexelSize_x", "uMainTex_TexelSize_y", "uMaskCenter_x", "uMaskCenter_y", "uMaskRadius", "uRcpMaskSmoothness"],
        second: false,
        out: ["t119", "t120", "t121", "t122"],
        body: `float t1 = B(uBlurSize * uMainTex_TexelSize_x);
float t2 = B(1.0 * uMainTex_TexelSize_y);
float t3 = B(t1 * 0.0);
float t4 = B(t2 * uBlurSize);
float t5 = B(ux + (-uMaskCenter_x));
float t6 = B(uy + (-uMaskCenter_y));
float t7 = B(t5 * t5);
float t8 = B(t6 * t6);
float t9 = B(t7 + t8);
float t10 = B(sqrt(t9));
float t11 = B(t10 + (-uMaskRadius));
float t12 = uRcpMaskSmoothness;
float t13 = B(t12 * t11);
float t14 = B(min(max(t13, 0.0), 1.0));
float t15 = B(t14 * -2.0);
float t16 = B(t15 + 3.0);
float t17 = B(t14 * t14);
float t18 = B((-t16) * t17);
float t19 = B(t18 + 1.0);
float t20 = B(max(t19, 0.0));
float t21 = B((-t20) + 1.0);
float t22 = B(t3 * t21);
float t23 = B(t4 * t21);
float t24 = B(t22 + ux);
float t25 = B(t23 + uy);
vec4 ts1 = sampleA(vec2(t24, t25));
float t26 = B(ts1.x * 0.194594607);
float t27 = B(ts1.y * 0.194594607);
float t28 = B(ts1.z * 0.194594607);
float t29 = B(ts1.w * 0.194594607);
vec4 ts2 = sampleA(vec2(ux, uy));
float t30 = B(ts2.x * 0.227026999);
float t31 = B(ts2.y * 0.227026999);
float t32 = B(ts2.z * 0.227026999);
float t33 = B(ts2.w * 0.227026999);
float t34 = B(t30 + t26);
float t35 = B(t31 + t27);
float t36 = B(t32 + t28);
float t37 = B(t33 + t29);
float t38 = B((-t3) * t21);
float t39 = B((-t4) * t21);
float t40 = B(t38 + ux);
float t41 = B(t39 + uy);
float t42 = B(t4 * t21);
vec4 ts3 = sampleA(vec2(t40, t41));
float t43 = B(ts3.x * 0.194594607);
float t44 = B(ts3.y * 0.194594607);
float t45 = B(ts3.z * 0.194594607);
float t46 = B(ts3.w * 0.194594607);
float t47 = B(t43 + t34);
float t48 = B(t44 + t35);
float t49 = B(t45 + t36);
float t50 = B(t46 + t37);
float t51 = B(t21 * 0.0);
float t52 = B(t42 * 2.0);
float t53 = B(t21 * 0.0);
float t54 = B(t42 * 3.0);
float t55 = B(t51 + ux);
float t56 = B(t52 + uy);
float t57 = B(t53 + ux);
float t58 = B(t54 + uy);
vec4 ts4 = sampleA(vec2(t55, t56));
vec4 ts5 = sampleA(vec2(t57, t58));
float t59 = B(ts4.x * 0.121621601);
float t60 = B(ts4.y * 0.121621601);
float t61 = B(ts4.z * 0.121621601);
float t62 = B(ts4.w * 0.121621601);
float t63 = B(t59 + t47);
float t64 = B(t60 + t48);
float t65 = B(t61 + t49);
float t66 = B(t62 + t50);
float t67 = B((-t21) * 0.0);
float t68 = B((-t42) * 2.0);
float t69 = B((-t21) * 0.0);
float t70 = B((-t42) * 3.0);
float t71 = B(t67 + ux);
float t72 = B(t68 + uy);
float t73 = B(t69 + ux);
float t74 = B(t70 + uy);
vec4 ts6 = sampleA(vec2(t71, t72));
vec4 ts7 = sampleA(vec2(t73, t74));
float t75 = B(ts6.x * 0.121621601);
float t76 = B(ts6.y * 0.121621601);
float t77 = B(ts6.z * 0.121621601);
float t78 = B(ts6.w * 0.121621601);
float t79 = B(t75 + t63);
float t80 = B(t76 + t64);
float t81 = B(t77 + t65);
float t82 = B(t78 + t66);
float t83 = B(ts5.x * 0.0540539995);
float t84 = B(ts5.y * 0.0540539995);
float t85 = B(ts5.z * 0.0540539995);
float t86 = B(ts5.w * 0.0540539995);
float t87 = B(t83 + t79);
float t88 = B(t84 + t80);
float t89 = B(t85 + t81);
float t90 = B(t86 + t82);
float t91 = B(ts7.x * 0.0540539995);
float t92 = B(ts7.y * 0.0540539995);
float t93 = B(ts7.z * 0.0540539995);
float t94 = B(ts7.w * 0.0540539995);
float t95 = B(t91 + t87);
float t96 = B(t92 + t88);
float t97 = B(t93 + t89);
float t98 = B(t94 + t90);
float t99 = B(t21 * 0.0);
float t100 = B(t42 * 4.0);
float t101 = B(t99 + ux);
float t102 = B(t100 + uy);
float t103 = B((-t21) * 0.0);
float t104 = B((-t42) * 4.0);
float t105 = B(t103 + ux);
float t106 = B(t104 + uy);
vec4 ts8 = sampleA(vec2(t105, t106));
vec4 ts9 = sampleA(vec2(t101, t102));
float t107 = B(ts9.x * 0.0162160005);
float t108 = B(ts9.y * 0.0162160005);
float t109 = B(ts9.z * 0.0162160005);
float t110 = B(ts9.w * 0.0162160005);
float t111 = B(t107 + t95);
float t112 = B(t108 + t96);
float t113 = B(t109 + t97);
float t114 = B(t110 + t98);
float t115 = B(ts8.x * 0.0162160005);
float t116 = B(ts8.y * 0.0162160005);
float t117 = B(ts8.z * 0.0162160005);
float t118 = B(ts8.w * 0.0162160005);
float t119 = B(t115 + t111);
float t120 = B(t116 + t112);
float t121 = B(t117 + t113);
float t122 = B(t118 + t114);`,
    },
    postCopy: {
        uniforms: [],
        second: false,
        out: ["ts1.x", "ts1.y", "ts1.z", "1.0"],
        body: `vec4 ts1 = sampleA(vec2(ux, uy));`,
    },
    postBox: {
        uniforms: ["uHGMobileBlurSettings_w", "uHGMobileBlurSettings_y", "uHGMobileBlurSettings_z", "uMainTex_TexelSize_x", "uMainTex_TexelSize_y"],
        second: false,
        out: ["t53", "t54", "t55", "t56"],
        body: `float t1 = B(uMainTex_TexelSize_x * uHGMobileBlurSettings_y);
float t2 = B(uMainTex_TexelSize_y * uHGMobileBlurSettings_y);
float t3 = B(uMainTex_TexelSize_x * uHGMobileBlurSettings_y);
float t4 = B(uMainTex_TexelSize_y * uHGMobileBlurSettings_y);
float t5 = B(t1 * uHGMobileBlurSettings_z);
float t6 = B(t2 * uHGMobileBlurSettings_z);
float t7 = B(t3 * uHGMobileBlurSettings_z);
float t8 = B(t4 * uHGMobileBlurSettings_z);
float t9 = B(t5 * uHGMobileBlurSettings_w);
float t10 = B(t6 * uHGMobileBlurSettings_w);
float t11 = B(t7 * uHGMobileBlurSettings_w);
float t12 = B(t8 * uHGMobileBlurSettings_w);
float t13 = B(t9 * -1.0);
float t14 = B(t10 * -1.0);
float t15 = B(t11 * 1.0);
float t16 = B(t10 * -1.0);
float t17 = B(t13 + ux);
float t18 = B(t14 + uy);
float t19 = B(t15 + ux);
float t20 = B(t16 + uy);
float t21 = B(t9 * -1.0);
float t22 = B(t12 * 1.0);
float t23 = B(t11 * 1.0);
float t24 = B(t12 * 1.0);
float t25 = B(t21 + ux);
float t26 = B(t22 + uy);
float t27 = B(t23 + ux);
float t28 = B(t24 + uy);
vec4 ts1 = sampleA(vec2(t19, t20));
vec4 ts2 = sampleA(vec2(t17, t18));
float t29 = B(ts1.x * 0.25);
float t30 = B(ts1.y * 0.25);
float t31 = B(ts1.z * 0.25);
float t32 = B(ts1.w * 0.25);
float t33 = B(ts2.x * 0.25);
float t34 = B(ts2.y * 0.25);
float t35 = B(ts2.z * 0.25);
float t36 = B(ts2.w * 0.25);
float t37 = B(t33 + t29);
float t38 = B(t34 + t30);
float t39 = B(t35 + t31);
float t40 = B(t36 + t32);
vec4 ts3 = sampleA(vec2(t25, t26));
vec4 ts4 = sampleA(vec2(t27, t28));
float t41 = B(ts3.x * 0.25);
float t42 = B(ts3.y * 0.25);
float t43 = B(ts3.z * 0.25);
float t44 = B(ts3.w * 0.25);
float t45 = B(t41 + t37);
float t46 = B(t42 + t38);
float t47 = B(t43 + t39);
float t48 = B(t44 + t40);
float t49 = B(ts4.x * 0.25);
float t50 = B(ts4.y * 0.25);
float t51 = B(ts4.z * 0.25);
float t52 = B(ts4.w * 0.25);
float t53 = B(t49 + t45);
float t54 = B(t50 + t46);
float t55 = B(t51 + t47);
float t56 = B(t52 + t48);`,
    },
    postMix: {
        uniforms: ["uHGMobileBlurSettings_x"],
        second: true,
        out: ["t10", "t11", "t12", "t9"],
        body: `vec4 ts1 = sampleA(vec2(ux, uy));
vec4 ts2 = sampleB(vec2(ux, uy));
float t1 = B((-ts1.x) + ts2.x);
float t2 = B((-ts1.y) + ts2.y);
float t3 = B((-ts1.z) + ts2.z);
float t4 = B((-ts1.w) + ts2.w);
float t5 = B(uHGMobileBlurSettings_x * t4);
float t6 = B(uHGMobileBlurSettings_x * t1);
float t7 = B(uHGMobileBlurSettings_x * t2);
float t8 = B(uHGMobileBlurSettings_x * t3);
float t9 = B(t5 + ts1.w);
float t10 = B(t6 + ts1.x);
float t11 = B(t7 + ts1.y);
float t12 = B(t8 + ts1.z);`,
    },
} as const satisfies Record<string, FxProgramSpec>;
