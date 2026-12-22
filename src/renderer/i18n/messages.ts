import type { SupportedLocale } from '@shared/types';

export interface TranslationDictionary {
  common: {
    save: string;
    saving: string;
    saved: string;
    cancel: string;
    close: string;
    back: string;
    confirm: string;
    delete: string;
    edit: string;
    create: string;
    add: string;
    refresh: string;
    search: string;
    reset: string;
    test: string;
    testing: string;
    clear: string;
    apply: string;
    yes: string;
    no: string;
    active: string;
    inactive: string;
    loading: string;
    noResults: string;
    errorTitle: string;
    all: string;
    credits: string;
    none: string;
    details: string;
    status: string;
    actions: string;
    name: string;
    description: string;
    notes: string;
  };
  hud: {
    escPause: string;
    tabCentral: string;
    approvalsPending: string;
    cameraFree: string;
    cameraFollow: string;
    interactHint: string;
    quickTools: string;
  };
  pause: {
    title: string;
    subtitle: string;
    hintAgentsAlive: string;
    resume: string;
    settings: string;
    controlsGuide: string;
    quit: string;
    tabs: {
      controls: string;
      language: string;
      graphics: string;
      audio: string;
    };
    controls: {
      title: string;
      subtitle: string;
      pressKey: string;
      clickToRebind: string;
      conflictDetected: string;
      resetDefaults: string;
      unsavedChanges: string;
      saveBindings: string;
      categories: {
        movement: string;
        camera: string;
        interaction: string;
        interface: string;
        builder: string;
      };
      actions: Record<string, string>;
    };
    language: {
      title: string;
      subtitle: string;
      aiUntranslatedNote: string;
      ptBR: string;
      enUS: string;
    };
    graphics: {
      title: string;
      subtitle: string;
      renderStyle: string;
      native: string;
      pixelated: string;
      pixelScale: string;
      displayMode: string;
      windowed: string;
      borderless: string;
      fullscreen: string;
      resolutionPreset: string;
      qualityPreset: string;
      msaa: string;
      vsync: string;
      renderScale: string;
      shadowQuality: string;
      syncNote: string;
    };
    audio: {
      title: string;
      subtitle: string;
      enabled: string;
      masterVolume: string;
      musicVolume: string;
      ambientVolume: string;
      sfxVolume: string;
      vnSoundEnabled: string;
    };
    quitConfirm: {
      title: string;
      safeBody: string;
      activeWorkBody: string;
      activeTurns: string;
      runningTasks: string;
      activeWorkflows: string;
      pendingApprovals: string;
      confirmQuit: string;
      confirmQuitAnyway: string;
      keepPlaying: string;
    };
  };
  central: {
    title: string;
    subtitle: string;
    backToMansion: string;
    companionBadge: string;
    alertsTitle: string;
    noAlerts: string;
    tabs: {
      overview: string;
      agents: string;
      conversations: string;
      team: string;
      blueprint: string;
      organization: string;
      tasks: string;
      store: string;
      dependencies: string;
      aiSettings: string;
      permissions: string;
      system: string;
    };
    overview: {
      activeAgents: string;
      runningTasks: string;
      pendingReviews: string;
      pendingApprovals: string;
      workflowRuns: string;
      tokensTotal: string;
      estimatedCost: string;
      walletCredits: string;
      recentErrors: string;
      noRecentErrors: string;
      recentUsage: string;
      openInTab: string;
      quickActions: string;
    };
    agents: {
      title: string;
      newAgent: string;
      searchPlaceholder: string;
      filterAllStatuses: string;
      filterAllDepts: string;
      selectAgentPrompt: string;
      subtabs: {
        conversation: string;
        profile: string;
        personality: string;
        role: string;
        model: string;
        usage: string;
        tasks: string;
        history: string;
      };
      personalityDecoupledNote: string;
      roleDecoupledNote: string;
      templateSelect: string;
      saveAsTemplate: string;
      templateNamePlaceholder: string;
      socialName: string;
      formOfAddress: string;
      tone: string;
      formality: string;
      humor: string;
      narrativeStyle: string;
      responseStyle: string;
      traits: string;
      commPrefs: string;
      conversationInstructions: string;
      assignedRole: string;
      department: string;
      supervisor: string;
      authorityLevel: string;
      maxConcurrency: string;
      canDelegate: string;
      canReview: string;
      linkedProvider: string;
      linkedModel: string;
      bindModel: string;
      capabilitiesTitle: string;
      testProvider: string;
    };
    tasks: {
      title: string;
      newTask: string;
      goalMode: string;
      directTaskMode: string;
      submitGoal: string;
      createTask: string;
      allStatuses: string;
      taskDetails: string;
      executionsTitle: string;
      executionsSubtitle: string;
      deliverablesTitle: string;
      reviewsTitle: string;
      dependenciesTitle: string;
      statuses: Record<string, string>;
    };
    store: {
      title: string;
      subtitle: string;
      walletBalance: string;
      searchPlaceholder: string;
      sortName: string;
      sortPriceAsc: string;
      sortPriceDesc: string;
      buyAction: string;
      ownedBadge: string;
      installedBadge: string;
      availableToPlace: string;
      installInBuilder: string;
      invalidAssetWarning: string;
      dimensions: string;
      allowedFloors: string;
      supportType: string;
      recentTransactions: string;
      allCategories: string;
      purchaseSuccess: string;
      installSent: string;
    };
    ai: {
      title: string;
      subtabs: {
        providers: string;
        credentials: string;
        usage: string;
      };
      addProvider: string;
      providerKind: string;
      providerName: string;
      endpointUrl: string;
      binaryPath: string;
      defaultModel: string;
      enabled: string;
      apiKeyWriteOnly: string;
      apiKeyPlaceholder: string;
      keyConfigured: string;
      keyNotConfigured: string;
      clearKey: string;
      capabilitiesMatrix: string;
      discoveredModels: string;
      usageFilters: string;
      byAgent: string;
      byModel: string;
      byProvider: string;
      byProject: string;
      usageSources: {
        provider_reported: string;
        adapter_calculated: string;
        estimated: string;
        local: string;
        unavailable: string;
      };
      pricingRules: string;
      limitsTitle: string;
      addLimit: string;
      scopeType: string;
      targetId: string;
      dailyTokens: string;
      monthlyTokens: string;
      dailyRequests: string;
      monthlyBudgetUsd: string;
      alertThresholdPct: string;
      onLimitAction: string;
      grantOverride: string;
      localZeroCostNote: string;
    };
  };
}

export const MESSAGES: Record<SupportedLocale, TranslationDictionary> = {
  'pt-BR': {
    common: {
      save: 'Salvar',
      saving: 'Salvando...',
      saved: 'Salvo com sucesso',
      cancel: 'Cancelar',
      close: 'Fechar',
      back: 'Voltar',
      confirm: 'Confirmar',
      delete: 'Excluir',
      edit: 'Editar',
      create: 'Criar',
      add: 'Adicionar',
      refresh: 'Atualizar',
      search: 'Buscar',
      reset: 'Restaurar padrão',
      test: 'Testar conexão',
      testing: 'Testando...',
      clear: 'Limpar',
      apply: 'Aplicar',
      yes: 'Sim',
      no: 'Não',
      active: 'Ativo',
      inactive: 'Inativo',
      loading: 'Carregando...',
      noResults: 'Nenhum registro encontrado.',
      errorTitle: 'Ocorreu um erro',
      all: 'Todos',
      credits: 'créditos',
      none: 'Nenhum',
      details: 'Detalhes',
      status: 'Status',
      actions: 'Ações',
      name: 'Nome',
      description: 'Descrição',
      notes: 'Observações',
    },
    hud: {
      escPause: '[ESC] Pausa',
      tabCentral: '[TAB] Central',
      approvalsPending: 'aprovação(ões) pendente(s)',
      cameraFree: 'Câmera Livre [Y]',
      cameraFollow: 'Seguindo Master [Y]',
      interactHint: 'Aproxime-se para interagir [F]',
      quickTools: 'Ferramentas rápidas',
    },
    pause: {
      title: 'Menu de Pausa',
      subtitle:
        'Simulação local pausada — tarefas e execuções em andamento no backend continuam normalmente.',
      hintAgentsAlive: 'Os agentes de IA continuam operando em segundo plano.',
      resume: 'Continuar',
      settings: 'Configurações',
      controlsGuide: 'Controles',
      quit: 'Sair',
      tabs: {
        controls: 'Controles',
        language: 'Idioma',
        graphics: 'Gráficos',
        audio: 'Áudio',
      },
      controls: {
        title: 'Remapeamento de Controles',
        subtitle:
          'Clique em uma tecla para atribuir outro atalho. Conflitos são detectados automaticamente.',
        pressKey: 'Pressione uma tecla...',
        clickToRebind: 'Alterar',
        conflictDetected: 'Esta tecla já está vinculada a outra ação:',
        resetDefaults: 'Restaurar controles padrão',
        unsavedChanges: 'Alterações de teclas prontas para salvar.',
        saveBindings: 'Salvar controles',
        categories: {
          movement: 'Movimentação',
          camera: 'Câmera',
          interaction: 'Interação',
          interface: 'Interface',
          builder: 'Construtor',
        },
        actions: {
          move_up: 'Mover para cima',
          move_down: 'Mover para baixo',
          move_left: 'Mover para esquerda',
          move_right: 'Mover para direita',
          run: 'Correr (segurar)',
          slow_walk: 'Andar devagar (segurar)',
          jump: 'Pular / sair da água',
          interact: 'Interagir com objeto/personagem',
          camera_rotate_left: 'Girar câmera (anti-horário)',
          camera_rotate_right: 'Girar câmera (horário)',
          open_pets: 'Abrir Pets',
          open_wardrobe: 'Abrir Guarda-roupa',
          controls_help: 'Ajuda de controles',
          pause_menu: 'Abrir/Fechar Menu de Pausa',
          command_center: 'Abrir/Fechar Central do Master',
          toggle_camera: 'Alternar Câmera Livre / Seguir',
          toggle_builder: 'Abrir/Fechar Construtor [B]',
          builder_rotate: 'Rotacionar objeto (Construtor)',
          builder_delete: 'Alternar modo Remover (Construtor)',
          builder_cancel: 'Cancelar ferramenta atual',
        },
      },
      language: {
        title: 'Idioma da Interface',
        subtitle: 'Altera instantaneamente rótulos, menus, diálogos e páginas administrativas.',
        aiUntranslatedNote:
          'Respostas geradas pelos agentes de IA, logs técnicos e conteúdos livres do usuário permanecem em seu idioma original.',
        ptBR: 'Português (Brasil)',
        enUS: 'English (US)',
      },
      graphics: {
        title: 'Qualidade Gráfica e Renderização',
        subtitle:
          'As preferências são persistidas no backend e sincronizadas com Electron e Godot 4.7.',
        renderStyle: 'Estilo de Renderização',
        native: 'Nativo (1:1)',
        pixelated: 'Pixelado (Estilo Retrô)',
        pixelScale: 'Escala do Modo Pixelado',
        displayMode: 'Modo de Exibição',
        windowed: 'Janela',
        borderless: 'Janela sem Bordas',
        fullscreen: 'Tela Cheia',
        resolutionPreset: 'Resolução',
        qualityPreset: 'Perfil de Qualidade',
        msaa: 'Suavização (MSAA)',
        vsync: 'VSync',
        renderScale: 'Escala Interna de Renderização',
        shadowQuality: 'Qualidade de Sombras',
        syncNote: 'No cliente 3D Godot, mudanças visuais são aplicadas ao salvar.',
      },
      audio: {
        title: 'Mixer de Áudio',
        subtitle: 'Ajuste os volumes por canal e ative ou silencie efeitos sem reiniciar.',
        enabled: 'Áudio geral ativo',
        masterVolume: 'Volume Geral (Master)',
        musicVolume: 'Música',
        ambientVolume: 'Ambiente da Mansão',
        sfxVolume: 'Efeitos Sonoros (SFX)',
        vnSoundEnabled: 'Sons nos diálogos',
      },
      quitConfirm: {
        title: 'Encerrar AI MANSION?',
        safeBody: 'Não há execuções ativas no momento. O encerramento é seguro.',
        activeWorkBody:
          'Existem atividades em andamento no backend. Sair agora pode interromper sessões locais.',
        activeTurns: 'Turnos em streaming ativo',
        runningTasks: 'Tarefas em execução',
        activeWorkflows: 'Workflows ativos',
        pendingApprovals: 'Aprovações aguardando resposta',
        confirmQuit: 'Confirmar e Sair',
        confirmQuitAnyway: 'Sair mesmo assim',
        keepPlaying: 'Voltar para a Mansão',
      },
    },
    central: {
      title: 'Central do Master',
      subtitle: 'Administração organizacional, agentes, workflows, loja e inteligência artificial.',
      backToMansion: 'Voltar à Mansão [TAB]',
      companionBadge: 'Janela Central Sincronizada',
      alertsTitle: 'Alertas e Aprovações',
      noAlerts: 'Nenhum alerta pendente no momento.',
      tabs: {
        overview: 'Visão Geral',
        agents: 'Agentes',
        conversations: 'Conversas',
        team: 'IAs & Workflows',
        blueprint: 'Blueprint',
        organization: 'Organização',
        tasks: 'Tarefas',
        store: 'Loja',
        dependencies: 'Ferramentas',
        aiSettings: 'Configurações de IA',
        permissions: 'Permissões',
        system: 'Sistema',
      },
      overview: {
        activeAgents: 'Agentes Conectados',
        runningTasks: 'Tarefas em Execução',
        pendingReviews: 'Revisões Pendentes',
        pendingApprovals: 'Aprovações Humanas',
        workflowRuns: 'Workflows Ativos',
        tokensTotal: 'Tokens Registrados',
        estimatedCost: 'Custo Estimado + Confirmado',
        walletCredits: 'Saldo da Mansão',
        recentErrors: 'Erros e Alertas Recentes',
        noRecentErrors: 'Sem falhas recentes nos adaptadores ou execuções.',
        recentUsage: 'Consumo Recente por Provedor',
        openInTab: 'Abrir seção',
        quickActions: 'Ações Rápidas',
      },
      agents: {
        title: 'Quadro de Agentes e Personagens',
        newAgent: 'Novo Personagem / Agente',
        searchPlaceholder: 'Buscar por nome, função ou ID...',
        filterAllStatuses: 'Todos os status',
        filterAllDepts: 'Todos os departamentos',
        selectAgentPrompt: 'Selecione um agente na lista à esquerda para visualizar e editar.',
        subtabs: {
          conversation: 'Conversa',
          profile: 'Perfil',
          personality: 'Personalidade',
          role: 'Cargo',
          model: 'Modelo',
          usage: 'Consumo',
          tasks: 'Tarefas',
          history: 'Histórico',
        },
        personalityDecoupledNote:
          'Personalidade define apenas o comportamento social e estilo conversacional (forma de tratamento, humor, tom). Não altera permissões nem autoridade profissional.',
        roleDecoupledNote:
          'Cargo define escopo organizacional, ferramentas autorizadas, supervisor, equipe e participação em workflows. Totalmente independente da personalidade.',
        templateSelect: 'Modelo de Personalidade Reutilizável',
        saveAsTemplate: 'Salvar como Modelo Reutilizável',
        templateNamePlaceholder: 'Nome do template (ex.: Conselheiro Elegante)',
        socialName: 'Nome Social',
        formOfAddress: 'Forma de Tratamento',
        tone: 'Tom de Voz',
        formality: 'Formalidade',
        humor: 'Estilo de Humor',
        narrativeStyle: 'Estilo Narrativo',
        responseStyle: 'Estilo de Resposta',
        traits: 'Traços Comportamentais (separados por vírgula)',
        commPrefs: 'Preferências de Comunicação (separadas por vírgula)',
        conversationInstructions: 'Instruções de Conversa (Camada Social)',
        assignedRole: 'Cargo Profissional',
        department: 'Departamento',
        supervisor: 'Supervisor Direto',
        authorityLevel: 'Nível de Autoridade',
        maxConcurrency: 'Concorrência Máxima',
        canDelegate: 'Pode delegar tarefas',
        canReview: 'Pode revisar entregas',
        linkedProvider: 'Provedor Vinculado',
        linkedModel: 'Modelo Selecionado',
        bindModel: 'Vincular Provedor e Modelo',
        capabilitiesTitle: 'Capacidades Reais do Adaptador',
        testProvider: 'Testar Provedor',
      },
      tasks: {
        title: 'Gestão de Tarefas e Execuções',
        newTask: 'Nova Tarefa / Objetivo',
        goalMode: 'Objetivo Supervisionado (Orquestrador)',
        directTaskMode: 'Tarefa Direta',
        submitGoal: 'Submeter Objetivo ao Orquestrador',
        createTask: 'Criar Tarefa',
        allStatuses: 'Todos os estados',
        taskDetails: 'Detalhes da Tarefa',
        executionsTitle: 'Tentativas e Execuções',
        executionsSubtitle:
          'Uma tarefa representa o objetivo persistido; cada execução registra uma rodada real de trabalho ou retentativa.',
        deliverablesTitle: 'Entregas e Versões',
        reviewsTitle: 'Revisões e Validações',
        dependenciesTitle: 'Dependências',
        statuses: {
          pending: 'Pendente',
          assigned: 'Atribuída',
          blocked: 'Bloqueada',
          running: 'Em execução',
          waiting_approval: 'Aguardando aprovação',
          in_review: 'Em revisão',
          completed: 'Concluída',
          failed: 'Falhou',
          rejected: 'Rejeitada',
          cancelled: 'Cancelada',
        },
      },
      store: {
        title: 'Loja da Mansão & Catálogo de Mobília',
        subtitle:
          'Itens reais sincronizados com o catálogo do Construtor Godot 4.7. Adquira novos móveis e instale direto na mansão.',
        walletBalance: 'Saldo Disponível',
        searchPlaceholder: 'Buscar móveis, iluminação, decoração...',
        sortName: 'Ordenar: Nome (A-Z)',
        sortPriceAsc: 'Ordenar: Menor preço',
        sortPriceDesc: 'Ordenar: Maior preço',
        buyAction: 'Adquirir Item',
        ownedBadge: 'Possuído',
        installedBadge: 'Instalado(s)',
        availableToPlace: 'Disponível para instalar',
        installInBuilder: 'Instalar no Builder [B]',
        invalidAssetWarning: 'Asset sem cena/modelo válido — instalação bloqueada.',
        dimensions: 'Dimensões',
        allowedFloors: 'Pavimentos permitidos',
        supportType: 'Tipo de suporte',
        recentTransactions: 'Transações Recentes',
        allCategories: 'Todas as Categorias',
        purchaseSuccess: 'Item adquirido e adicionado ao inventário!',
        installSent: 'Item selecionado para instalação no Construtor!',
      },
      ai: {
        title: 'Configurações de IA, Credenciais e Limites',
        subtabs: {
          providers: 'Provedores & Modelos',
          credentials: 'API Keys & Credenciais',
          usage: 'Consumo, Tokens & Limites',
        },
        addProvider: 'Novo Provedor',
        providerKind: 'Tipo de Provedor',
        providerName: 'Nome de Exibição',
        endpointUrl: 'URL do Endpoint',
        binaryPath: 'Caminho do Executável / CLI',
        defaultModel: 'Modelo Padrão',
        enabled: 'Habilitado',
        apiKeyWriteOnly: 'Nova API Key (somente escrita — armazenada via DPAPI)',
        apiKeyPlaceholder: 'Cole a nova API key apenas para criar ou substituir...',
        keyConfigured: 'Credencial protegida configurada',
        keyNotConfigured: 'Sem credencial salva',
        clearKey: 'Remover Credencial',
        capabilitiesMatrix: 'Matriz de Capacidades Reais',
        discoveredModels: 'Modelos Disponíveis',
        usageFilters: 'Filtros de Consumo',
        byAgent: 'Por Agente',
        byModel: 'Por Modelo',
        byProvider: 'Por Provedor',
        byProject: 'Por Projeto',
        usageSources: {
          provider_reported: 'Informado pelo provedor',
          adapter_calculated: 'Calculado pelo adaptador',
          estimated: 'Estimado (tabela local)',
          local: 'Modelo local ($0)',
          unavailable: 'Indisponível',
        },
        pricingRules: 'Regras de Preço Estimado (por 1M tokens)',
        limitsTitle: 'Limites e Orçamentos de Consumo',
        addLimit: 'Salvar Regra de Limite',
        scopeType: 'Escopo',
        targetId: 'Alvo (ID ou *)',
        dailyTokens: 'Limite Diário (Tokens)',
        monthlyTokens: 'Limite Mensal (Tokens)',
        dailyRequests: 'Limite Diário (Requisições)',
        monthlyBudgetUsd: 'Orçamento Mensal (USD)',
        alertThresholdPct: 'Alerta em (%)',
        onLimitAction: 'Ação ao Atingir',
        grantOverride: 'Liberar Override Temporário (1h)',
        localZeroCostNote:
          'Modelos locais (Ollama / LM Studio) exibem custo $0 como execução local real.',
      },
    },
  },
  'en-US': {
    common: {
      save: 'Save',
      saving: 'Saving...',
      saved: 'Saved successfully',
      cancel: 'Cancel',
      close: 'Close',
      back: 'Back',
      confirm: 'Confirm',
      delete: 'Delete',
      edit: 'Edit',
      create: 'Create',
      add: 'Add',
      refresh: 'Refresh',
      search: 'Search',
      reset: 'Restore defaults',
      test: 'Test connection',
      testing: 'Testing...',
      clear: 'Clear',
      apply: 'Apply',
      yes: 'Yes',
      no: 'No',
      active: 'Active',
      inactive: 'Inactive',
      loading: 'Loading...',
      noResults: 'No records found.',
      errorTitle: 'An error occurred',
      all: 'All',
      credits: 'credits',
      none: 'None',
      details: 'Details',
      status: 'Status',
      actions: 'Actions',
      name: 'Name',
      description: 'Description',
      notes: 'Notes',
    },
    hud: {
      escPause: '[ESC] Pause',
      tabCentral: '[TAB] Command Center',
      approvalsPending: 'pending approval(s)',
      cameraFree: 'Free Camera [Y]',
      cameraFollow: 'Follow Master [Y]',
      interactHint: 'Approach to interact [F]',
      quickTools: 'Quick tools',
    },
    pause: {
      title: 'Pause Menu',
      subtitle: 'Local simulation paused — active backend AI runs and workflows continue normally.',
      hintAgentsAlive: 'AI agents keep running in the background.',
      resume: 'Resume',
      settings: 'Settings',
      controlsGuide: 'Controls',
      quit: 'Quit',
      tabs: {
        controls: 'Controls',
        language: 'Language',
        graphics: 'Graphics',
        audio: 'Audio',
      },
      controls: {
        title: 'Control Remapping',
        subtitle:
          'Click a key binding to assign a new shortcut. Conflicts are checked automatically.',
        pressKey: 'Press a key...',
        clickToRebind: 'Rebind',
        conflictDetected: 'This key is already assigned to another action:',
        resetDefaults: 'Restore default controls',
        unsavedChanges: 'Pending keybinding changes.',
        saveBindings: 'Save bindings',
        categories: {
          movement: 'Movement',
          camera: 'Camera',
          interaction: 'Interaction',
          interface: 'Interface',
          builder: 'Builder',
        },
        actions: {
          move_up: 'Move up',
          move_down: 'Move down',
          move_left: 'Move left',
          move_right: 'Move right',
          run: 'Run (hold)',
          slow_walk: 'Slow walk (hold)',
          jump: 'Jump / leave the water',
          interact: 'Interact with object/character',
          camera_rotate_left: 'Rotate camera (counter-clockwise)',
          camera_rotate_right: 'Rotate camera (clockwise)',
          open_pets: 'Open Pets',
          open_wardrobe: 'Open Wardrobe',
          controls_help: 'Controls help',
          pause_menu: 'Open/Close Pause Menu',
          command_center: 'Open/Close Command Center',
          toggle_camera: 'Toggle Free / Follow Camera',
          toggle_builder: 'Open/Close Builder [B]',
          builder_rotate: 'Rotate object (Builder)',
          builder_delete: 'Toggle Delete tool (Builder)',
          builder_cancel: 'Cancel active tool',
        },
      },
      language: {
        title: 'Interface Language',
        subtitle: 'Updates labels, menus, dialogs, and management tabs immediately.',
        aiUntranslatedNote:
          'AI agent responses, technical logs, and free-form user inputs stay in their original language.',
        ptBR: 'Português (Brasil)',
        enUS: 'English (US)',
      },
      graphics: {
        title: 'Graphics & Rendering',
        subtitle: 'Preferences persist in the backend and sync with Electron and Godot 4.7.',
        renderStyle: 'Render Style',
        native: 'Native (1:1)',
        pixelated: 'Pixelated (Retro)',
        pixelScale: 'Pixel Scale Factor',
        displayMode: 'Display Mode',
        windowed: 'Windowed',
        borderless: 'Borderless Window',
        fullscreen: 'Fullscreen',
        resolutionPreset: 'Resolution',
        qualityPreset: 'Quality Preset',
        msaa: 'Anti-Aliasing (MSAA)',
        vsync: 'VSync',
        renderScale: 'Internal Render Scale',
        shadowQuality: 'Shadow Quality',
        syncNote: 'In the Godot 3D client, visual updates apply immediately upon saving.',
      },
      audio: {
        title: 'Audio Mixer',
        subtitle: 'Adjust per-channel volumes or mute sound without restarting.',
        enabled: 'Master audio enabled',
        masterVolume: 'Master Volume',
        musicVolume: 'Music',
        ambientVolume: 'Mansion Ambience',
        sfxVolume: 'Sound Effects (SFX)',
        vnSoundEnabled: 'Dialogue sounds',
      },
      quitConfirm: {
        title: 'Quit AI MANSION?',
        safeBody: 'No active executions are running right now. Safe to exit.',
        activeWorkBody:
          'Active work is still running in the backend. Quitting now may interrupt local sessions.',
        activeTurns: 'Active streaming turns',
        runningTasks: 'Running tasks',
        activeWorkflows: 'Active workflows',
        pendingApprovals: 'Pending approvals',
        confirmQuit: 'Confirm & Quit',
        confirmQuitAnyway: 'Quit Anyway',
        keepPlaying: 'Return to Mansion',
      },
    },
    central: {
      title: 'Master Command Center',
      subtitle: 'Organization management, agents, workflows, store, and AI configuration.',
      backToMansion: 'Back to Mansion [TAB]',
      companionBadge: 'Synchronized Central Window',
      alertsTitle: 'Alerts & Approvals',
      noAlerts: 'No pending alerts right now.',
      tabs: {
        overview: 'Overview',
        agents: 'Agents',
        conversations: 'Conversations',
        team: 'AIs & Workflows',
        blueprint: 'Blueprint',
        organization: 'Organization',
        tasks: 'Tasks',
        store: 'Store',
        dependencies: 'Tools',
        aiSettings: 'AI Settings',
        permissions: 'Permissions',
        system: 'System',
      },
      overview: {
        activeAgents: 'Connected Agents',
        runningTasks: 'Running Tasks',
        pendingReviews: 'Pending Reviews',
        pendingApprovals: 'Human Approvals',
        workflowRuns: 'Active Workflows',
        tokensTotal: 'Recorded Tokens',
        estimatedCost: 'Confirmed + Estimated Cost',
        walletCredits: 'Mansion Balance',
        recentErrors: 'Recent Errors & Alerts',
        noRecentErrors: 'No recent adapter or execution failures.',
        recentUsage: 'Recent Provider Usage',
        openInTab: 'Open section',
        quickActions: 'Quick Actions',
      },
      agents: {
        title: 'Agents & Characters Roster',
        newAgent: 'New Character / Agent',
        searchPlaceholder: 'Search by name, role, or ID...',
        filterAllStatuses: 'All statuses',
        filterAllDepts: 'All departments',
        selectAgentPrompt: 'Select an agent from the left list to inspect or edit.',
        subtabs: {
          conversation: 'Conversation',
          profile: 'Profile',
          personality: 'Personality',
          role: 'Role',
          model: 'Model',
          usage: 'Usage',
          tasks: 'Tasks',
          history: 'History',
        },
        personalityDecoupledNote:
          'Personality controls only social behavior and conversational tone (address style, humor, voice). It does not grant permissions or job authority.',
        roleDecoupledNote:
          'Role controls organizational scope, permitted tools, supervisor, department, and workflow duties. Fully decoupled from personality.',
        templateSelect: 'Reusable Personality Template',
        saveAsTemplate: 'Save as Reusable Template',
        templateNamePlaceholder: 'Template name (e.g. Concise Advisor)',
        socialName: 'Social Name',
        formOfAddress: 'Form of Address',
        tone: 'Tone',
        formality: 'Formality',
        humor: 'Humor Style',
        narrativeStyle: 'Narrative Style',
        responseStyle: 'Response Style',
        traits: 'Behavioral Traits (comma-separated)',
        commPrefs: 'Communication Preferences (comma-separated)',
        conversationInstructions: 'Conversation Instructions (Social Layer)',
        assignedRole: 'Organizational Role',
        department: 'Department',
        supervisor: 'Direct Supervisor',
        authorityLevel: 'Authority Level',
        maxConcurrency: 'Max Concurrency',
        canDelegate: 'Can delegate tasks',
        canReview: 'Can review deliverables',
        linkedProvider: 'Linked Provider',
        linkedModel: 'Selected Model',
        bindModel: 'Bind Provider & Model',
        capabilitiesTitle: 'Verified Adapter Capabilities',
        testProvider: 'Test Provider',
      },
      tasks: {
        title: 'Tasks & Executions Management',
        newTask: 'New Task / Goal',
        goalMode: 'Supervised Goal (Orchestrator)',
        directTaskMode: 'Direct Task',
        submitGoal: 'Submit Goal to Orchestrator',
        createTask: 'Create Task',
        allStatuses: 'All statuses',
        taskDetails: 'Task Details',
        executionsTitle: 'Execution Attempts',
        executionsSubtitle:
          'A Task is the persistent work item; each Execution records a real run attempt or retry.',
        deliverablesTitle: 'Deliverables & Versions',
        reviewsTitle: 'Reviews & Validations',
        dependenciesTitle: 'Dependencies',
        statuses: {
          pending: 'Pending',
          assigned: 'Assigned',
          blocked: 'Blocked',
          running: 'Running',
          waiting_approval: 'Waiting approval',
          in_review: 'In review',
          completed: 'Completed',
          failed: 'Failed',
          rejected: 'Rejected',
          cancelled: 'Cancelled',
        },
      },
      store: {
        title: 'Mansion Store & Furniture Catalog',
        subtitle:
          'Real assets synchronized with the Godot 4.7 Builder catalog. Purchase items and place them directly in the mansion.',
        walletBalance: 'Available Balance',
        searchPlaceholder: 'Search furniture, lighting, decor...',
        sortName: 'Sort: Name (A-Z)',
        sortPriceAsc: 'Sort: Lowest price',
        sortPriceDesc: 'Sort: Highest price',
        buyAction: 'Purchase Item',
        ownedBadge: 'Owned',
        installedBadge: 'Installed',
        availableToPlace: 'Ready to place',
        installInBuilder: 'Install in Builder [B]',
        invalidAssetWarning: 'Asset missing valid 3D scene/model — installation disabled.',
        dimensions: 'Dimensions',
        allowedFloors: 'Allowed floors',
        supportType: 'Support type',
        recentTransactions: 'Recent Transactions',
        allCategories: 'All Categories',
        purchaseSuccess: 'Item purchased and added to your inventory!',
        installSent: 'Item selected for installation in Builder!',
      },
      ai: {
        title: 'AI Configuration, Credentials & Limits',
        subtabs: {
          providers: 'Providers & Models',
          credentials: 'API Keys & Credentials',
          usage: 'Usage, Tokens & Limits',
        },
        addProvider: 'New Provider',
        providerKind: 'Provider Type',
        providerName: 'Display Name',
        endpointUrl: 'Endpoint URL',
        binaryPath: 'Binary / CLI Path',
        defaultModel: 'Default Model',
        enabled: 'Enabled',
        apiKeyWriteOnly: 'New API Key (write-only — stored via DPAPI)',
        apiKeyPlaceholder: 'Paste a new key only to add or replace...',
        keyConfigured: 'Protected credential saved',
        keyNotConfigured: 'No credential saved',
        clearKey: 'Remove Credential',
        capabilitiesMatrix: 'Real Capability Matrix',
        discoveredModels: 'Available Models',
        usageFilters: 'Usage Filters',
        byAgent: 'By Agent',
        byModel: 'By Model',
        byProvider: 'By Provider',
        byProject: 'By Project',
        usageSources: {
          provider_reported: 'Provider reported',
          adapter_calculated: 'Adapter calculated',
          estimated: 'Estimated (local table)',
          local: 'Local model ($0)',
          unavailable: 'Unavailable',
        },
        pricingRules: 'Estimated Pricing Rules (per 1M tokens)',
        limitsTitle: 'Usage Limits & Budgets',
        addLimit: 'Save Limit Rule',
        scopeType: 'Scope',
        targetId: 'Target ID (or *)',
        dailyTokens: 'Daily Limit (Tokens)',
        monthlyTokens: 'Monthly Limit (Tokens)',
        dailyRequests: 'Daily Requests',
        monthlyBudgetUsd: 'Monthly Budget (USD)',
        alertThresholdPct: 'Alert at (%)',
        onLimitAction: 'Action on Limit',
        grantOverride: 'Grant Temporary Override (1h)',
        localZeroCostNote: 'Local models (Ollama / LM Studio) show $0 actual local execution.',
      },
    },
  },
};

export function getLocaleMessages(locale: SupportedLocale = 'pt-BR'): TranslationDictionary {
  return MESSAGES[locale];
}
