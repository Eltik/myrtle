// Generated from the dumped MobileBlur passes 0 to 2 and the decoded Blend-Blit blend; focus.test.ts pins them to the dump text.
import type { FxProgramSpec } from "./cameraFxPrograms";

export const FOCUS_PROGRAMS = {
    focusDown: {
        uniforms: ["uTexel_x", "uTexel_y"],
        second: false,
        out: ["t18", "t22", "t26", "t30"],
        body: `float t1 = B(ux + uTexel_x);
float t2 = B(uy + uTexel_y);
vec4 s3 = sampleA(vec2(t1, t2));
float t4 = B(uTexel_x * -0.5);
float t5 = B(t4 + ux);
float t6 = B(uTexel_y * -0.5);
float t7 = B(t6 + uy);
vec4 s8 = sampleA(vec2(t5, t7));
float t9 = B(uTexel_x * 0.5);
float t10 = B(t9 + ux);
vec4 s11 = sampleA(vec2(t10, t7));
float t12 = B(uTexel_y * 0.5);
float t13 = B(t12 + uy);
vec4 s14 = sampleA(vec2(t5, t13));
float t15 = B(s3.x + s8.x);
float t16 = B(t15 + s11.x);
float t17 = B(t16 + s14.x);
float t18 = B(t17 * 0.25);
float t19 = B(s3.y + s8.y);
float t20 = B(t19 + s11.y);
float t21 = B(t20 + s14.y);
float t22 = B(t21 * 0.25);
float t23 = B(s3.z + s8.z);
float t24 = B(t23 + s11.z);
float t25 = B(t24 + s14.z);
float t26 = B(t25 * 0.25);
float t27 = B(s3.w + s8.w);
float t28 = B(t27 + s11.w);
float t29 = B(t28 + s14.w);
float t30 = B(t29 * 0.25);`,
    },
    focusV: {
        uniforms: ["uParameter_x", "uTexel_x", "uTexel_y", "uW_0", "uW_1", "uW_2", "uW_3"],
        second: false,
        out: ["t77", "t79", "t81", "t83"],
        body: `float t1 = B(uParameter_x * uTexel_x);
float t2 = B(1.0 * uTexel_y);
float t3 = B(0.0 * t1);
float t4 = B(uParameter_x * t2);
float t5 = B((-t3) * 3.0);
float t6 = B(t5 + ux);
float t7 = B((-t4) * 3.0);
float t8 = B(t7 + uy);
vec4 s9 = sampleA(vec2(t6, t8));
float t10 = B(s9.x * uW_0);
float t11 = B(t10 + 0.0);
float t12 = B(s9.y * uW_0);
float t13 = B(t12 + 0.0);
float t14 = B(s9.z * uW_0);
float t15 = B(t14 + 0.0);
float t16 = B(s9.w * 0.0);
float t17 = B(t16 + 0.0);
float t18 = B(t6 + t3);
float t19 = B(t8 + t4);
vec4 s20 = sampleA(vec2(t18, t19));
float t21 = B(s20.x * uW_1);
float t22 = B(t21 + t11);
float t23 = B(s20.y * uW_1);
float t24 = B(t23 + t13);
float t25 = B(s20.z * uW_1);
float t26 = B(t25 + t15);
float t27 = B(s20.w * 0.0);
float t28 = B(t27 + t17);
float t29 = B(t18 + t3);
float t30 = B(t19 + t4);
vec4 s31 = sampleA(vec2(t29, t30));
float t32 = B(s31.x * uW_2);
float t33 = B(t32 + t22);
float t34 = B(s31.y * uW_2);
float t35 = B(t34 + t24);
float t36 = B(s31.z * uW_2);
float t37 = B(t36 + t26);
float t38 = B(s31.w * 0.0);
float t39 = B(t38 + t28);
float t40 = B(t29 + t3);
float t41 = B(t30 + t4);
vec4 s42 = sampleA(vec2(t40, t41));
float t43 = B(s42.x * uW_3);
float t44 = B(t43 + t33);
float t45 = B(s42.y * uW_3);
float t46 = B(t45 + t35);
float t47 = B(s42.z * uW_3);
float t48 = B(t47 + t37);
float t49 = B(s42.w * 1.0);
float t50 = B(t49 + t39);
float t51 = B(t40 + t3);
float t52 = B(t41 + t4);
vec4 s53 = sampleA(vec2(t51, t52));
float t54 = B(s53.x * uW_2);
float t55 = B(t54 + t44);
float t56 = B(s53.y * uW_2);
float t57 = B(t56 + t46);
float t58 = B(s53.z * uW_2);
float t59 = B(t58 + t48);
float t60 = B(s53.w * 0.0);
float t61 = B(t60 + t50);
float t62 = B(t51 + t3);
float t63 = B(t52 + t4);
vec4 s64 = sampleA(vec2(t62, t63));
float t65 = B(s64.x * uW_1);
float t66 = B(t65 + t55);
float t67 = B(s64.y * uW_1);
float t68 = B(t67 + t57);
float t69 = B(s64.z * uW_1);
float t70 = B(t69 + t59);
float t71 = B(s64.w * 0.0);
float t72 = B(t71 + t61);
float t73 = B(t62 + t3);
float t74 = B(t63 + t4);
vec4 s75 = sampleA(vec2(t73, t74));
float t76 = B(s75.x * uW_0);
float t77 = B(t76 + t66);
float t78 = B(s75.y * uW_0);
float t79 = B(t78 + t68);
float t80 = B(s75.z * uW_0);
float t81 = B(t80 + t70);
float t82 = B(s75.w * 0.0);
float t83 = B(t82 + t72);`,
    },
    focusH: {
        uniforms: ["uParameter_x", "uTexel_x", "uTexel_y", "uW_0", "uW_1", "uW_2", "uW_3"],
        second: false,
        out: ["t77", "t79", "t81", "t83"],
        body: `float t1 = B(1.0 * uTexel_x);
float t2 = B(uParameter_x * uTexel_y);
float t3 = B(uParameter_x * t1);
float t4 = B(0.0 * t2);
float t5 = B((-t3) * 3.0);
float t6 = B(t5 + ux);
float t7 = B((-t4) * 3.0);
float t8 = B(t7 + uy);
vec4 s9 = sampleA(vec2(t6, t8));
float t10 = B(s9.x * uW_0);
float t11 = B(t10 + 0.0);
float t12 = B(s9.y * uW_0);
float t13 = B(t12 + 0.0);
float t14 = B(s9.z * uW_0);
float t15 = B(t14 + 0.0);
float t16 = B(s9.w * 0.0);
float t17 = B(t16 + 0.0);
float t18 = B(t6 + t3);
float t19 = B(t8 + t4);
vec4 s20 = sampleA(vec2(t18, t19));
float t21 = B(s20.x * uW_1);
float t22 = B(t21 + t11);
float t23 = B(s20.y * uW_1);
float t24 = B(t23 + t13);
float t25 = B(s20.z * uW_1);
float t26 = B(t25 + t15);
float t27 = B(s20.w * 0.0);
float t28 = B(t27 + t17);
float t29 = B(t18 + t3);
float t30 = B(t19 + t4);
vec4 s31 = sampleA(vec2(t29, t30));
float t32 = B(s31.x * uW_2);
float t33 = B(t32 + t22);
float t34 = B(s31.y * uW_2);
float t35 = B(t34 + t24);
float t36 = B(s31.z * uW_2);
float t37 = B(t36 + t26);
float t38 = B(s31.w * 0.0);
float t39 = B(t38 + t28);
float t40 = B(t29 + t3);
float t41 = B(t30 + t4);
vec4 s42 = sampleA(vec2(t40, t41));
float t43 = B(s42.x * uW_3);
float t44 = B(t43 + t33);
float t45 = B(s42.y * uW_3);
float t46 = B(t45 + t35);
float t47 = B(s42.z * uW_3);
float t48 = B(t47 + t37);
float t49 = B(s42.w * 1.0);
float t50 = B(t49 + t39);
float t51 = B(t40 + t3);
float t52 = B(t41 + t4);
vec4 s53 = sampleA(vec2(t51, t52));
float t54 = B(s53.x * uW_2);
float t55 = B(t54 + t44);
float t56 = B(s53.y * uW_2);
float t57 = B(t56 + t46);
float t58 = B(s53.z * uW_2);
float t59 = B(t58 + t48);
float t60 = B(s53.w * 0.0);
float t61 = B(t60 + t50);
float t62 = B(t51 + t3);
float t63 = B(t52 + t4);
vec4 s64 = sampleA(vec2(t62, t63));
float t65 = B(s64.x * uW_1);
float t66 = B(t65 + t55);
float t67 = B(s64.y * uW_1);
float t68 = B(t67 + t57);
float t69 = B(s64.z * uW_1);
float t70 = B(t69 + t59);
float t71 = B(s64.w * 0.0);
float t72 = B(t71 + t61);
float t73 = B(t62 + t3);
float t74 = B(t63 + t4);
vec4 s75 = sampleA(vec2(t73, t74));
float t76 = B(s75.x * uW_0);
float t77 = B(t76 + t66);
float t78 = B(s75.y * uW_0);
float t79 = B(t78 + t68);
float t80 = B(s75.z * uW_0);
float t81 = B(t80 + t70);
float t82 = B(s75.w * 0.0);
float t83 = B(t82 + t72);`,
    },
    focusGhost: {
        uniforms: [],
        second: true,
        out: ["t5", "t8", "t11", "t14"],
        body: `ivec2 at = ivec2(gl_FragCoord.xy);
vec4 d = texelB(at.x, at.y);
vec4 s1 = sampleA(vec2(ux, uy));
float t2 = B(1.0 - d.w);
float t3 = B(s1.x * t2);
float t4 = B(d.x * d.w);
float t5 = B(t3 + t4);
float t6 = B(s1.y * t2);
float t7 = B(d.y * d.w);
float t8 = B(t6 + t7);
float t9 = B(s1.z * t2);
float t10 = B(d.z * d.w);
float t11 = B(t9 + t10);
float t12 = B(s1.w * 0.0);
float t13 = B(d.w * 1.0);
float t14 = B(t12 + t13);`,
    },
} as const satisfies Record<string, FxProgramSpec>;
