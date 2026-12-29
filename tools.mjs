// Read-only MCP tool catalog for a shared multi-GPU Linux research lab.
// Every tool declares readOnlyHint: true, strict JSON Schema bounds, and
// model-readable validation messages so AI Connect can call them safely
// without API keys or write side effects on the server.

export const GPU_NODES = [
  {
    nodeId: 'gpu-a100-01',
    gpuModel: 'A100',
    gpuCount: 1,
    vramPerGpuGb: 80,
    totalVramGb: 80,
    os: 'Ubuntu 22.04 LTS',
    cudaDriver: '12.4',
    executionPolicy: 'Docker containers only; no host pip or conda installs.',
    bestFor: ['7-seed PyTorch training', '3D nnU-Net v2 whole-body segmentation', 'large-batch fine-tuning'],
  },
  {
    nodeId: 'gpu-a6000-01',
    gpuModel: 'RTX A6000',
    gpuCount: 2,
    vramPerGpuGb: 48,
    totalVramGb: 96,
    os: 'Ubuntu 22.04 LTS',
    cudaDriver: '12.4',
    executionPolicy: 'Docker containers only; pin CUDA_VISIBLE_DEVICES to assigned card.',
    bestFor: ['multi-fold cross-validation', 'interactive Jupyter notebooks', '3D ROI preprocessing'],
  },
];

export const RUNBOOKS = [
  {
    id: 'rb-containers',
    topic: 'containers',
    title: 'Container-Only Workload Policy',
    summary: 'All training, package installs, and experiments must run inside your named Docker container rather than on the Linux host.',
    steps: [
      'Check your assigned container name with docker ps --format "table {{.Names}}\\t{{.Status}}".',
      'Attach to your running container with docker exec -it <container-name> bash.',
      'Install Python dependencies inside the container environment and pin versions in requirements.txt.',
      'Mount datasets read-only when possible and write checkpoints only under /workspace or your assigned scratch directory.',
    ],
  },
  {
    id: 'rb-telemetry',
    topic: 'gpu-telemetry',
    title: 'Checking Real GPU Availability vs. Idle VRAM',
    summary: 'A GPU with 0% compute utilization can still be blocked by an idle notebook or exited script holding VRAM.',
    steps: [
      'Run nvidia-smi --query-gpu=index,name,memory.used,memory.total,utilization.gpu --format=csv.',
      'Inspect per-process VRAM ownership with nvidia-smi --query-compute-apps=pid,process_name,used_memory --format=csv.',
      'Check the lab fail-closed availability summary before launching a multi-hour run; treat missing or failed telemetry as unknown rather than free.',
      'Stop idle Jupyter kernels once training completes so VRAM returns to the shared pool.',
    ],
  },
  {
    id: 'rb-storage',
    topic: 'storage',
    title: 'Checkpoints, Scratch Quotas, and Cleanup',
    summary: 'Keep root disk usage below 80% so Docker layers and training checkpoints do not fail mid-epoch.',
    steps: [
      'Check available disk space with df -h / /data before starting a new fold.',
      'Store raw datasets under /data (shared read-only) and keep only best + latest model checkpoints.',
      'Prune stopped temporary containers and dangling build caches during scheduled maintenance windows.',
    ],
  },
  {
    id: 'rb-networking',
    topic: 'networking',
    title: 'SSH Tunneling and Port-Mapping Rules',
    summary: 'Keep Jupyter, TensorBoard, and Prometheus exporters bound to loopback and access them over SSH port forwarding.',
    steps: [
      'Bind interactive dashboards to 127.0.0.1 inside your container rather than exposing 0.0.0.0 publicly.',
      'Check the lab port-mapping registry before reserving a new container port.',
      'Forward locally with ssh -L 8888:127.0.0.1:<assigned-port> <user>@<server-host>.',
    ],
  },
  {
    id: 'rb-training',
    topic: 'training',
    title: 'Reproducible PyTorch and nnU-Net Training Runs',
    summary: 'Prevent data leakage and silent crashes with deterministic splits, pinned GPUs, and tmux sessions.',
    steps: [
      'Launch long training runs inside tmux or screen so SSH disconnects do not terminate training.',
      'Pin GPU visibility explicitly with CUDA_VISIBLE_DEVICES=0 before invoking Python.',
      'Enforce patient-grouped or time-grouped validation splits before running hyperparameter sweeps.',
      'Log git commit hash, config parameters, and validation metrics alongside every saved checkpoint.',
    ],
  },
];

export const SYMPTOMS = {
  oom: {
    symptom: 'oom',
    title: 'CUDA Out of Memory (OOM)',
    likelyCauses: [
      'Another researcher or an idle notebook kernel is already holding VRAM on the same GPU index.',
      'Batch size or 3D patch size exceeds single-card memory budget without gradient accumulation or mixed precision.',
    ],
    diagnosticCommands: [
      'nvidia-smi --query-gpu=index,memory.used,memory.total,utilization.gpu --format=csv',
      'nvidia-smi --query-compute-apps=pid,process_name,used_memory --format=csv',
    ],
    resolutionSteps: [
      'Confirm the selected GPU has sufficient free memory before retrying; switch CUDA_VISIBLE_DEVICES if a second card is free.',
      'Enable automatic mixed precision (torch.amp.autocast) and reduce micro-batch size with gradient accumulation.',
      'Close idle notebook kernels that still hold cached CUDA allocations.',
    ],
    escalateWhen: 'An unowned process holds VRAM for more than 24 hours at 0% compute utilization.',
  },
  'idle-vram': {
    symptom: 'idle-vram',
    title: 'Idle-Parked VRAM (0% Compute, High Memory Used)',
    likelyCauses: [
      'An interactive Jupyter kernel finished executing but stayed alive with PyTorch allocator cache reserved.',
      'A background training script hung on a dataloader or waiting I/O call.',
    ],
    diagnosticCommands: [
      'nvidia-smi --query-compute-apps=pid,used_memory --format=csv',
      'ps -o pid,etime,cmd -p <pid>',
    ],
    resolutionSteps: [
      'Identify the container owning the PID via cgroup inspection rather than killing host PIDs blindly.',
      'Ask the container owner to shut down the idle notebook kernel or save and terminate the hung run.',
      'Treat unreachable telemetry as unknown (fail closed) instead of assuming the card is idle.',
    ],
    escalateWhen: 'The container owner is unreachable and the card blocks scheduled batch training.',
  },
  'cuda-mismatch': {
    symptom: 'cuda-mismatch',
    title: 'PyTorch Cannot Detect CUDA or Driver Version Mismatch',
    likelyCauses: [
      'Container was started without --gpus all or NVIDIA Container Toolkit runtime flags.',
      'PyTorch wheel inside the container was built for a newer CUDA runtime than the host driver supports.',
    ],
    diagnosticCommands: [
      'nvidia-smi',
      'python -c "import torch; print(torch.__version__, torch.version.cuda, torch.cuda.is_available())"',
    ],
    resolutionSteps: [
      'Verify nvidia-smi works inside the container; if not, recreate the container with GPU passthrough enabled.',
      'Install a PyTorch wheel matching CUDA 12.4 or earlier to stay compatible with the host driver.',
    ],
    escalateWhen: 'nvidia-smi fails on the host itself or reports NVML driver/library mismatch after a kernel update.',
  },
  'disk-quota': {
    symptom: 'disk-quota',
    title: 'No Space Left on Device During Training or Docker Pull',
    likelyCauses: [
      'Accumulated per-epoch checkpoints or uncompressed temporary volumes filled the partition.',
      'Stale Docker images or build caches accumulated on /var/lib/docker.',
    ],
    diagnosticCommands: [
      'df -h / /data /workspace',
      'du -sh /workspace/* | sort -h | tail -n 10',
    ],
    resolutionSteps: [
      'Delete redundant intermediate checkpoints while keeping best validation and final epoch weights.',
      'Move read-only raw datasets to shared /data storage instead of duplicating copies per container.',
    ],
    escalateWhen: 'System root (/) exceeds 90% utilization due to shared Docker layer storage.',
  },
  'port-conflict': {
    symptom: 'port-conflict',
    title: 'Address Already in Use When Starting Dashboard or Notebook',
    likelyCauses: [
      'Another container or a leftover background server is bound to the same host port.',
    ],
    diagnosticCommands: [
      'ss -tlnp | grep <port>',
      'docker ps --format "table {{.Names}}\\t{{.Ports}}"',
    ],
    resolutionSteps: [
      'Check the lab port-mapping sheet and pick your assigned container port.',
      'Bind services to 127.0.0.1 and forward over SSH instead of opening extra public host ports.',
    ],
    escalateWhen: 'An unregistered service is listening on your assigned port range.',
  },
};

export const ONBOARDING_CHECKLISTS = {
  'pytorch-training': {
    workload: 'pytorch-training',
    title: 'PyTorch Training Onboarding',
    prerequisites: [
      'SSH key registered and lab host access verified.',
      'Dedicated Docker container provisioned with assigned port range.',
      'Dataset path confirmed under shared read-only /data mount.',
    ],
    firstRunChecks: [
      'Run nvidia-smi and python -c "import torch; assert torch.cuda.is_available()" inside your container.',
      'Verify tmux is available for long-running jobs.',
      'Confirm checkpoint output writes to /workspace and passes a 1-epoch smoke run.',
    ],
  },
  'medical-imaging-nnunet': {
    workload: 'medical-imaging-nnunet',
    title: '3D Medical Imaging (nnU-Net v2) Onboarding',
    prerequisites: [
      'Verify nnUNet_raw, nnUNet_preprocessed, and nnUNet_results environment variables inside the container.',
      'Confirm CT/PET channel ordering and NIfTI affine physical coordinates before preprocessing.',
      'Verify patient-grouped cross-validation splits so slices or scans from one patient never span train and validation.',
    ],
    firstRunChecks: [
      'Run nnUNetv2_plan_and_preprocess with --verify_dataset_integrity.',
      'Pin CUDA_VISIBLE_DEVICES and confirm sufficient /workspace storage for 5-fold checkpoints.',
      'Inspect sample predictions and physical spacing alignment in ITK-SNAP after fold 0.',
    ],
  },
  'inference-benchmark': {
    workload: 'inference-benchmark',
    title: 'Inference & Throughput Benchmark Onboarding',
    prerequisites: [
      'Reserve an unshared GPU window so concurrent jobs do not skew latency measurements.',
      'Pin random seeds, batch sizes, precision mode (FP16/BF16), and warmup iterations in config.',
    ],
    firstRunChecks: [
      'Verify 0% competing GPU compute utilization via nvidia-smi before starting the timed loop.',
      'Record peak VRAM, p50/p95 latency, and hardware/driver metadata alongside results.',
    ],
  },
};

export const GPU_MODELS = [...new Set(GPU_NODES.map((n) => n.gpuModel))];
export const RUNBOOK_TOPICS = [...new Set(RUNBOOKS.map((r) => r.topic))];
export const SYMPTOM_KEYS = Object.keys(SYMPTOMS);
export const WORKLOAD_KEYS = Object.keys(ONBOARDING_CHECKLISTS);

export const LAB_TOOLS = [
  {
    name: 'list_gpu_nodes',
    description: 'List shared lab GPU servers, VRAM capacity, CUDA driver versions, and Docker execution policies. Omit gpuModel to list all nodes.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        gpuModel: {
          type: 'string',
          enum: GPU_MODELS,
          description: 'Filter servers by GPU model. Leave out to list every node.',
        },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'search_runbooks',
    description: 'Search shared GPU lab operational runbooks by topic or keyword. Omit both arguments to list all runbooks.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        topic: {
          type: 'string',
          enum: RUNBOOK_TOPICS,
          description: 'Filter runbooks by operational topic. Leave out for all topics.',
        },
        query: {
          type: 'string',
          maxLength: 200,
          description: 'Optional keyword to match against runbook titles, summaries, or steps.',
        },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'diagnose_gpu_symptom',
    description: 'Return fail-closed diagnostic commands, resolution steps, and escalation rules for a known GPU server error or symptom.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['symptom'],
      properties: {
        symptom: {
          type: 'string',
          enum: SYMPTOM_KEYS,
          description: 'Known failure symptom identifier.',
        },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_onboarding_checklist',
    description: 'Return the onboarding prerequisites and first-run verification checklist for a specific research workload.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['workload'],
      properties: {
        workload: {
          type: 'string',
          enum: WORKLOAD_KEYS,
          description: 'Workload category for researcher onboarding.',
        },
      },
    },
    annotations: { readOnlyHint: true },
  },
];

export function callLabTool(name, args = {}) {
  const input = args && typeof args === 'object' && !Array.isArray(args) ? args : {};

  if (name === 'list_gpu_nodes') {
    if (input.gpuModel !== undefined && !GPU_MODELS.includes(input.gpuModel)) {
      return { error: `gpuModel must be one of ${GPU_MODELS.join(', ')}, or left out.` };
    }
    const nodes = input.gpuModel ? GPU_NODES.filter((n) => n.gpuModel === input.gpuModel) : GPU_NODES;
    return { data: { nodes } };
  }

  if (name === 'search_runbooks') {
    if (input.topic !== undefined && !RUNBOOK_TOPICS.includes(input.topic)) {
      return { error: `topic must be one of ${RUNBOOK_TOPICS.join(', ')}, or left out.` };
    }
    if (input.query !== undefined && (typeof input.query !== 'string' || input.query.length > 200)) {
      return { error: 'query must be a string of at most 200 characters.' };
    }
    const q = typeof input.query === 'string' ? input.query.trim().toLowerCase() : '';
    const matches = RUNBOOKS.filter((rb) => {
      if (input.topic && rb.topic !== input.topic) return false;
      if (!q) return true;
      const hay = `${rb.title} ${rb.summary} ${rb.steps.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
    return { data: { count: matches.length, runbooks: matches } };
  }

  if (name === 'diagnose_gpu_symptom') {
    if (typeof input.symptom !== 'string' || !(input.symptom in SYMPTOMS)) {
      return { error: `symptom must be one of: ${SYMPTOM_KEYS.join(', ')}.` };
    }
    return { data: SYMPTOMS[input.symptom] };
  }

  if (name === 'get_onboarding_checklist') {
    if (typeof input.workload !== 'string' || !(input.workload in ONBOARDING_CHECKLISTS)) {
      return { error: `workload must be one of: ${WORKLOAD_KEYS.join(', ')}.` };
    }
    return { data: ONBOARDING_CHECKLISTS[input.workload] };
  }

  return { error: `Unknown tool: ${name}` };
}
