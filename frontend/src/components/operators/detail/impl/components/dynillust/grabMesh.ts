import * as PIXI from "pixi.js";
import { grabBeforeDraw } from "./grabPass";

/** A grab mesh: the pass state of its system draws it with `One Zero`; before it is drawn the target is copied. */
export class GrabMesh extends PIXI.Mesh<PIXI.Shader> {
    constructor(
        geometry: PIXI.Geometry,
        shader: PIXI.Shader,
        private readonly grabOnce: boolean,
    ) {
        super(geometry, shader);
    }

    protected override _render(renderer: PIXI.Renderer): void {
        if (!grabBeforeDraw(renderer, this.shader, this.grabOnce)) return;
        super._render(renderer);
    }
}
