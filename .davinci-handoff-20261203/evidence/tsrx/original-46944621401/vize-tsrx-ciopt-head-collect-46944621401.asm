
<stdin>:	file format elf64-x86-64

Disassembly of section .text:

0000000000417190 <vize_l4::lang::tsrx::component::collect>:
  417190:      	pushq	%rbp
  417191:      	pushq	%r15
  417193:      	pushq	%r14
  417195:      	pushq	%r13
  417197:      	pushq	%r12
  417199:      	pushq	%rbx
  41719a:      	subq	$0x48, %rsp
  41719e:      	movq	%rcx, 0x38(%rsp)
  4171a3:      	movq	%rdx, 0x40(%rsp)
  4171a8:      	movq	%rdi, 0x18(%rsp)
  4171ad:      	movq	$0x0, 0x20(%rsp)
  4171b6:      	movq	$0x8, 0x28(%rsp)
  4171bf:      	movq	$0x0, 0x30(%rsp)
  4171c8:      	movl	0x90(%rsi), %r14d
  4171cf:      	testq	%r14, %r14
  4171d2:      	je	0x4172fd <vize_l4::lang::tsrx::component::collect+0x16d>
  4171d8:      	movq	%r8, %r12
  4171db:      	movq	%rsi, %r13
  4171de:      	movq	0x88(%rsi), %rbx
  4171e5:      	shlq	$0x4, %r14
  4171e9:      	xorl	%ebp, %ebp
  4171eb:      	leaq	-0x391442(%rip), %r15   # 0x85db0 <anon.f00749f8e7441ee64c7553d87068eadf.31.llvm.5240285629936039911+0x7f1c>
  4171f2:      	jmp	0x41722e <vize_l4::lang::tsrx::component::collect+0x9e>
  4171f4:      	movq	0x8(%rbx,%rbp), %rax
  4171f9:      	movq	0x10(%rax), %rcx
  4171fd:      	movl	0x18(%rax), %r8d
  417201:      	leaq	0xc(%rsp), %rdi
  417206:      	movq	%r13, %rsi
  417209:      	movq	%r12, %rdx
  41720c:      	leaq	0x20(%rsp), %r9
  417211:      	callq	0x416ef0 <vize_l4::lang::tsrx::component::declarators>
  417216:      	cmpb	$-0x1, 0xc(%rsp)
  41721b:      	jne	0x417386 <vize_l4::lang::tsrx::component::collect+0x1f6>
  417221:      	addq	$0x10, %rbp
  417225:      	cmpq	%rbp, %r14
  417228:      	je	0x4172fd <vize_l4::lang::tsrx::component::collect+0x16d>
  41722e:      	movzbl	(%rbx,%rbp), %eax
  417232:      	addl	$-0x20, %eax
  417235:      	cmpl	$0x23, %eax
  417238:      	ja	0x417221 <vize_l4::lang::tsrx::component::collect+0x91>
  41723a:      	movslq	(%r15,%rax,4), %rax
  41723e:      	addq	%r15, %rax
  417241:      	jmpq	*%rax
  417243:      	movq	0x8(%rbx,%rbp), %rcx
  417248:      	leaq	0xc(%rsp), %rdi
  41724d:      	movq	%r13, %rsi
  417250:      	movq	%r12, %rdx
  417253:      	xorl	%r8d, %r8d
  417256:      	leaq	0x20(%rsp), %r9
  41725b:      	callq	0x416d00 <vize_l4::lang::tsrx::component::declaration>
  417260:      	jmp	0x417216 <vize_l4::lang::tsrx::component::collect+0x86>
  417262:      	nopw	%cs:(%rax,%rax)
  417270:      	movq	0x8(%rbx,%rbp), %rax
  417275:      	cmpb	$0x40, 0x10(%rax)
  417279:      	jne	0x417221 <vize_l4::lang::tsrx::component::collect+0x91>
  41727b:      	movq	0x18(%rax), %rcx
  41727f:      	leaq	0xc(%rsp), %rdi
  417284:      	movq	%r13, %rsi
  417287:      	movq	%r12, %rdx
  41728a:      	movl	$0x2, %r8d
  417290:      	leaq	0x20(%rsp), %r9
  417295:      	callq	0x416d00 <vize_l4::lang::tsrx::component::declaration>
  41729a:      	jmp	0x417216 <vize_l4::lang::tsrx::component::collect+0x86>
  41729f:      	movq	0x8(%rbx,%rbp), %rax
  4172a4:      	movzbl	0x10(%rax), %ecx
  4172a8:      	cmpl	$0x20, %ecx
  4172ab:      	je	0x4172d7 <vize_l4::lang::tsrx::component::collect+0x147>
  4172ad:      	cmpl	$0x21, %ecx
  4172b0:      	jne	0x417221 <vize_l4::lang::tsrx::component::collect+0x91>
  4172b6:      	movq	0x18(%rax), %rcx
  4172ba:      	leaq	0xc(%rsp), %rdi
  4172bf:      	movq	%r13, %rsi
  4172c2:      	movq	%r12, %rdx
  4172c5:      	xorl	%r8d, %r8d
  4172c8:      	leaq	0x20(%rsp), %r9
  4172cd:      	callq	0x416d00 <vize_l4::lang::tsrx::component::declaration>
  4172d2:      	jmp	0x417216 <vize_l4::lang::tsrx::component::collect+0x86>
  4172d7:      	movq	0x18(%rax), %rax
  4172db:      	movq	0x10(%rax), %rcx
  4172df:      	movl	0x18(%rax), %r8d
  4172e3:      	leaq	0xc(%rsp), %rdi
  4172e8:      	movq	%r13, %rsi
  4172eb:      	movq	%r12, %rdx
  4172ee:      	leaq	0x20(%rsp), %r9
  4172f3:      	callq	0x416ef0 <vize_l4::lang::tsrx::component::declarators>
  4172f8:      	jmp	0x417216 <vize_l4::lang::tsrx::component::collect+0x86>
  4172fd:      	movq	0x38(%rsp), %rax
  417302:      	testq	%rax, %rax
  417305:      	movq	0x18(%rsp), %rbp
  41730a:      	movq	0x40(%rsp), %r10
  41730f:      	je	0x41736f <vize_l4::lang::tsrx::component::collect+0x1df>
  417311:      	movq	0x30(%rsp), %rdx
  417316:      	testq	%rdx, %rdx
  417319:      	je	0x4173b2 <vize_l4::lang::tsrx::component::collect+0x222>
  41731f:      	leaq	(%rax,%rax,8), %rax
  417323:      	shlq	$0x5, %rax
  417327:      	addq	%r10, %rax
  41732a:      	movq	0x28(%rsp), %rcx
  41732f:      	imulq	$0x78, %rdx, %rsi
  417333:      	movl	0x110(%r10), %edx
  41733a:      	movl	0x114(%r10), %edi
  417341:      	addq	$0x120, %r10            # imm = 0x120
  417348:      	xorl	%r8d, %r8d
  41734b:      	jmp	0x417359 <vize_l4::lang::tsrx::component::collect+0x1c9>
  41734d:      	nopl	(%rax)
  417350:      	addq	$0x78, %r8
  417354:      	cmpq	%r8, %rsi
  417357:      	je	0x4173c0 <vize_l4::lang::tsrx::component::collect+0x230>
  417359:      	movq	0x48(%rcx,%r8), %r9
  41735e:      	cmpl	%edx, 0x10(%r9)
  417362:      	jne	0x417350 <vize_l4::lang::tsrx::component::collect+0x1c0>
  417364:      	cmpl	%edi, 0x14(%r9)
  417368:      	jne	0x417350 <vize_l4::lang::tsrx::component::collect+0x1c0>
  41736a:      	cmpq	%rax, %r10
  41736d:      	jne	0x417333 <vize_l4::lang::tsrx::component::collect+0x1a3>
  41736f:      	movq	0x30(%rsp), %rax
  417374:      	movq	%rax, 0x10(%rbp)
  417378:      	movups	0x20(%rsp), %xmm0
  41737d:      	movups	%xmm0, (%rbp)
  417381:      	jmp	0x417456 <vize_l4::lang::tsrx::component::collect+0x2c6>
  417386:      	movl	0x14(%rsp), %eax
  41738a:      	movq	0x18(%rsp), %rbp
  41738f:      	movl	%eax, 0x10(%rbp)
  417392:      	movq	0xc(%rsp), %rax
  417397:      	movq	%rax, 0x8(%rbp)
  41739b:      	movq	$-0x1, (%rbp)
  4173a3:      	movq	0x30(%rsp), %rbx
  4173a8:      	testq	%rbx, %rbx
  4173ab:      	jne	0x4173dc <vize_l4::lang::tsrx::component::collect+0x24c>
  4173ad:      	jmp	0x417443 <vize_l4::lang::tsrx::component::collect+0x2b3>
  4173b2:      	movl	0x110(%r10), %edx
  4173b9:      	movl	0x114(%r10), %edi
  4173c0:      	movb	$0x2, 0x8(%rbp)
  4173c4:      	movl	%edx, 0xc(%rbp)
  4173c7:      	movl	%edi, 0x10(%rbp)
  4173ca:      	movq	$-0x1, (%rbp)
  4173d2:      	movq	0x30(%rsp), %rbx
  4173d7:      	testq	%rbx, %rbx
  4173da:      	je	0x417443 <vize_l4::lang::tsrx::component::collect+0x2b3>
  4173dc:      	movq	0x28(%rsp), %r14
  4173e1:      	movabsq	$-0x8000000000000000, %r15 # imm = 0x8000000000000000
  4173eb:      	movl	$0x1, %r12d
  4173f1:      	movq	0xe53d0(%rip), %r13     # 0x4fc7c8 <writev+0x4fc7c8>
  4173f8:      	jmp	0x41741c <vize_l4::lang::tsrx::component::collect+0x28c>
  4173fa:      	nopw	(%rax,%rax)
  417400:      	movl	$0x10, %ecx
  417405:      	cmpq	$0x0, 0x8(%r14)
  41740a:      	je	0x417413 <vize_l4::lang::tsrx::component::collect+0x283>
  41740c:      	movq	(%r14,%rcx), %rdi
  417410:      	callq	*%r13
  417413:      	addq	$0x78, %r14
  417417:      	decq	%rbx
  41741a:      	je	0x417443 <vize_l4::lang::tsrx::component::collect+0x2b3>
  41741c:      	movq	(%r14), %rax
  41741f:      	movq	%rax, %rcx
  417422:      	xorq	%r15, %rcx
  417425:      	testq	%rax, %rax
  417428:      	cmovnsq	%r12, %rcx
  41742c:      	testq	%rcx, %rcx
  41742f:      	je	0x417413 <vize_l4::lang::tsrx::component::collect+0x283>
  417431:      	cmpq	$0x1, %rcx
  417435:      	jne	0x417400 <vize_l4::lang::tsrx::component::collect+0x270>
  417437:      	movl	$0x8, %ecx
  41743c:      	testq	%rax, %rax
  41743f:      	jne	0x41740c <vize_l4::lang::tsrx::component::collect+0x27c>
  417441:      	jmp	0x417413 <vize_l4::lang::tsrx::component::collect+0x283>
  417443:      	cmpq	$0x0, 0x20(%rsp)
  417449:      	je	0x417456 <vize_l4::lang::tsrx::component::collect+0x2c6>
  41744b:      	movq	0x28(%rsp), %rdi
  417450:      	callq	*0xe5372(%rip)          # 0x4fc7c8 <writev+0x4fc7c8>
  417456:      	movq	%rbp, %rax
  417459:      	addq	$0x48, %rsp
  41745d:      	popq	%rbx
  41745e:      	popq	%r12
  417460:      	popq	%r13
  417462:      	popq	%r14
  417464:      	popq	%r15
  417466:      	popq	%rbp
  417467:      	retq
  417468:      	movq	%rax, %rbx
  41746b:      	leaq	0x20(%rsp), %rdi
  417470:      	callq	0x406f40 <core::ptr::drop_glue::<alloc::vec::Vec<vize_l4::lang::tsrx::component::Component>>>
  417475:      	movq	%rbx, %rdi
  417478:      	callq	0x4d7470 <_Unwind_Resume@plt>
