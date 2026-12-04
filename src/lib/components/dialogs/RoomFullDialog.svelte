<script>
    import { onDestroy } from 'svelte';
    import Dialog, { Title, Content, Actions } from '@smui/dialog';
    import Button, { Label } from '@smui/button';
    import { goto } from '$app/navigation';
    import { openModals } from '$lib/stores/boardStore';
    import { languageStore } from '$lib/stores/languageStore';
    import { generateRoomId } from '$lib/utils/board';

    export let roomFullInfo = null;

    let open = false;
    let countedModal = false;

    $: isFull = Boolean(roomFullInfo);
    $: if (isFull !== open) {
        open = isFull;
    }

    $: if (open && !countedModal) {
        countedModal = true;
        openModals.update((n) => n + 1);
    } else if (!open && countedModal) {
        countedModal = false;
        openModals.update((n) => Math.max(0, n - 1));
    }

    onDestroy(() => {
        if (countedModal) {
            countedModal = false;
            openModals.update((n) => Math.max(0, n - 1));
        }
    });

    $: maxClients = roomFullInfo?.maxClients;
    $: roomId = roomFullInfo?.roomId || '';
    $: title = $languageStore === 'es' ? 'Sala completa' : 'Room is full';
    $: description = $languageStore === 'es'
        ? (maxClients
            ? `La sala "${roomId}" alcanzó el límite máximo de ${maxClients} participantes en simultáneo. Volvé a la página principal de Trazos para unirte a otra sala o crear una nueva.`
            : `La sala "${roomId}" alcanzó el límite máximo de participantes en simultáneo. Volvé a la página principal de Trazos para unirte a otra sala o crear una nueva.`)
        : (maxClients
            ? `The room "${roomId}" has reached the maximum of ${maxClients} simultaneous participants. Please go back to the Trazos home page to join another board or start a new one.`
            : `The room "${roomId}" has reached the maximum number of simultaneous participants. Please go back to the Trazos home page to join another board or start a new one.`);
    $: homeLabel = $languageStore === 'es' ? 'Volver al inicio' : 'Go to home page';
    $: newBoardLabel = $languageStore === 'es' ? 'Crear sala nueva' : 'Start a new board';

    function goHome() {
        goto('/');
    }

    function startNewBoard() {
        window.location.assign(`/board/${generateRoomId()}`);
    }
</script>

<Dialog
    bind:open
    scrimClickAction=""
    escapeKeyAction=""
    aria-labelledby="room-full-title"
    aria-describedby="room-full-content"
>
    <Title id="room-full-title">{title}</Title>
    <Content id="room-full-content">
        <p class="room-full-message">{description}</p>
    </Content>
    <Actions>
        <Button on:click={startNewBoard}>
            <Label>{newBoardLabel}</Label>
        </Button>
        <Button variant="raised" on:click={goHome}>
            <Label>{homeLabel}</Label>
        </Button>
    </Actions>
</Dialog>

<style>
    .room-full-message {
        line-height: 1.5;
        margin: 0;
    }
</style>
