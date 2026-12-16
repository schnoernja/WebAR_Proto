export function selectScenarios(config, frontendBase) {
  return config.scenarios.map(({ id, label, placement }) => {
    const { position = {}, scaleFactor, rotationDeg } = placement.transform;
    return {
      id,
      label,
      asset: new URL(placement.asset.replace(/^\//, ""), frontendBase).href,
      scale: scaleFactor,
      rotation: rotationDeg,
      position: { x: position.x ?? 0, y: position.y ?? 0, z: position.z ?? 0 }
    };
  });
}
