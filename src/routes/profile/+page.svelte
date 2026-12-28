<script lang="ts">
	import AppNav from '$lib/components/AppNav.svelte';
	import Profile from '$lib/components/Profile.svelte';
	import PayoutSetup from '$lib/components/PayoutSetup.svelte';
	import BlockedList from '$lib/components/BlockedList.svelte';
</script>

<svelte:head>
	<title>Profile | JobFinder</title>
</svelte:head>

<AppNav />

<div class="profile-page">
	<Profile />
	<PayoutSetup />
	<BlockedList />
</div>

<style>
	.profile-page {
		max-width: 820px;
		margin: 0 auto;
		padding: 1.75rem 1rem calc(4rem + var(--tabbar-h));
	}
</style>
