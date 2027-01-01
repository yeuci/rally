import {
  type Application,
  BUFFER_DYNAMIC,
  Entity,
  MASK_AFFECT_DYNAMIC,
  Mat4,
  MeshInstance,
  type Quat,
  type RenderComponent,
  Vec3,
  VertexBuffer,
  VertexFormat,
} from 'playcanvas';

/** A great many of one thing, all in one draw: fence posts, firs, wheels. They move along with `parent`. */
export class Flock {
  private readonly buffer: VertexBuffer;
  private readonly data: Float32Array;
  private readonly instance: MeshInstance;
  /** How large the model's own numbers are, and where its origin is. */
  private readonly own: Mat4;
  private readonly m = new Mat4();
  private readonly size = new Vec3();
  private n = 0;

  constructor(
    app: Application,
    parent: Entity,
    model: Entity,
    max: number,
    { cast = true, receive = false }: { cast?: boolean; receive?: boolean } = {},
  ) {
    const { graphicsDevice: device } = app;
    this.data = new Float32Array(max * 16);
    this.buffer = new VertexBuffer(device, VertexFormat.getDefaultInstancingFormat(device), max, {
      usage: BUFFER_DYNAMIC,
      data: this.data.buffer as ArrayBuffer,
    });
    const from = (model.findComponent('render') as RenderComponent).meshInstances[0]!;
    this.own = from.node.getWorldTransform().clone();
    const e = new Entity('flock');
    this.instance = new MeshInstance(from.mesh!, from.material!, e);
    this.instance.mask = MASK_AFFECT_DYNAMIC;
    this.instance.cull = false;
    this.instance.setInstancing(this.buffer);
    this.instance.instancingCount = 0;
    e.addComponent('render', { meshInstances: [this.instance], castShadows: cast, receiveShadows: receive });
    parent.addChild(e);
  }
  begin() {
    this.n = 0;
  }
  add(at: Vec3, turn: Quat, size = 1) {
    const o = this.n * 16;
    if (o >= this.data.length) return;
    this.m.setTRS(at, turn, this.size.set(size, size, size)).mul(this.own);
    this.data.set(this.m.data, o);
    this.n++;
  }
  end() {
    this.instance.instancingCount = this.n;
    this.instance.visible = this.n > 0;
    if (this.n) this.buffer.setData(this.data.buffer as ArrayBuffer);
  }
}
