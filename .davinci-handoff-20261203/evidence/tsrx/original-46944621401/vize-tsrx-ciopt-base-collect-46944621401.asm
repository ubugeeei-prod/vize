
<stdin>:	file format elf64-x86-64

Disassembly of section .text:

00000000004bfd40 <vize_l4::lang::tsrx::component::collect>:
  4bfd40:      	pushq	%rbp
  4bfd41:      	pushq	%r15
  4bfd43:      	pushq	%r14
  4bfd45:      	pushq	%r13
  4bfd47:      	pushq	%r12
  4bfd49:      	pushq	%rbx
  4bfd4a:      	subq	$0x48, %rsp
  4bfd4e:      	movq	%rcx, 0x38(%rsp)
  4bfd53:      	movq	%rdx, 0x40(%rsp)
  4bfd58:      	movq	%rdi, 0x18(%rsp)
  4bfd5d:      	movq	$0x0, 0x20(%rsp)
  4bfd66:      	movq	$0x8, 0x28(%rsp)
  4bfd6f:      	movq	$0x0, 0x30(%rsp)
  4bfd78:      	movl	0x90(%rsi), %r15d
  4bfd7f:      	testq	%r15, %r15
  4bfd82:      	je	0x4bfe84 <vize_l4::lang::tsrx::component::collect+0x144>
  4bfd88:      	movq	%rsi, %r12
  4bfd8b:      	movq	0x88(%rsi), %r14
  4bfd92:      	shlq	$0x4, %r15
  4bfd96:      	xorl	%ebx, %ebx
  4bfd98:      	leaq	-0x4360ab(%rip), %r13   # 0x89cf4 <anon.9529b634a31d45a1c7e913b40c403686.28.llvm.4686039044667175906+0x243>
  4bfd9f:      	leaq	0x20(%rsp), %rbp
  4bfda4:      	jmp	0x4bfdda <vize_l4::lang::tsrx::component::collect+0x9a>
  4bfda6:      	movq	0x8(%r14,%rbx), %rax
  4bfdab:      	movq	0x10(%rax), %rdx
  4bfdaf:      	movl	0x18(%rax), %ecx
  4bfdb2:      	leaq	0xc(%rsp), %rdi
  4bfdb7:      	movq	%r12, %rsi
  4bfdba:      	movq	%rbp, %r8
  4bfdbd:      	callq	0x4bfac0 <vize_l4::lang::tsrx::component::declarators>
  4bfdc2:      	cmpb	$-0x1, 0xc(%rsp)
  4bfdc7:      	jne	0x4bff16 <vize_l4::lang::tsrx::component::collect+0x1d6>
  4bfdcd:      	addq	$0x10, %rbx
  4bfdd1:      	cmpq	%rbx, %r15
  4bfdd4:      	je	0x4bfe84 <vize_l4::lang::tsrx::component::collect+0x144>
  4bfdda:      	movzbl	(%r14,%rbx), %eax
  4bfddf:      	addl	$-0x20, %eax
  4bfde2:      	cmpl	$0x23, %eax
  4bfde5:      	ja	0x4bfdcd <vize_l4::lang::tsrx::component::collect+0x8d>
  4bfde7:      	movslq	(%r13,%rax,4), %rax
  4bfdec:      	addq	%r13, %rax
  4bfdef:      	jmpq	*%rax
  4bfdf1:      	movq	0x8(%r14,%rbx), %rdx
  4bfdf6:      	leaq	0xc(%rsp), %rdi
  4bfdfb:      	movq	%r12, %rsi
  4bfdfe:      	xorl	%ecx, %ecx
  4bfe00:      	movq	%rbp, %r8
  4bfe03:      	callq	0x4bf8d0 <vize_l4::lang::tsrx::component::declaration>
  4bfe08:      	jmp	0x4bfdc2 <vize_l4::lang::tsrx::component::collect+0x82>
  4bfe0a:      	nopw	(%rax,%rax)
  4bfe10:      	movq	0x8(%r14,%rbx), %rax
  4bfe15:      	cmpb	$0x40, 0x10(%rax)
  4bfe19:      	jne	0x4bfdcd <vize_l4::lang::tsrx::component::collect+0x8d>
  4bfe1b:      	movq	0x18(%rax), %rdx
  4bfe1f:      	leaq	0xc(%rsp), %rdi
  4bfe24:      	movq	%r12, %rsi
  4bfe27:      	movl	$0x2, %ecx
  4bfe2c:      	movq	%rbp, %r8
  4bfe2f:      	callq	0x4bf8d0 <vize_l4::lang::tsrx::component::declaration>
  4bfe34:      	jmp	0x4bfdc2 <vize_l4::lang::tsrx::component::collect+0x82>
  4bfe36:      	movq	0x8(%r14,%rbx), %rax
  4bfe3b:      	movzbl	0x10(%rax), %ecx
  4bfe3f:      	cmpl	$0x20, %ecx
  4bfe42:      	je	0x4bfe64 <vize_l4::lang::tsrx::component::collect+0x124>
  4bfe44:      	cmpl	$0x21, %ecx
  4bfe47:      	jne	0x4bfdcd <vize_l4::lang::tsrx::component::collect+0x8d>
  4bfe49:      	movq	0x18(%rax), %rdx
  4bfe4d:      	leaq	0xc(%rsp), %rdi
  4bfe52:      	movq	%r12, %rsi
  4bfe55:      	xorl	%ecx, %ecx
  4bfe57:      	movq	%rbp, %r8
  4bfe5a:      	callq	0x4bf8d0 <vize_l4::lang::tsrx::component::declaration>
  4bfe5f:      	jmp	0x4bfdc2 <vize_l4::lang::tsrx::component::collect+0x82>
  4bfe64:      	movq	0x18(%rax), %rax
  4bfe68:      	movq	0x10(%rax), %rdx
  4bfe6c:      	movl	0x18(%rax), %ecx
  4bfe6f:      	leaq	0xc(%rsp), %rdi
  4bfe74:      	movq	%r12, %rsi
  4bfe77:      	movq	%rbp, %r8
  4bfe7a:      	callq	0x4bfac0 <vize_l4::lang::tsrx::component::declarators>
  4bfe7f:      	jmp	0x4bfdc2 <vize_l4::lang::tsrx::component::collect+0x82>
  4bfe84:      	movq	0x38(%rsp), %rax
  4bfe89:      	testq	%rax, %rax
  4bfe8c:      	movq	0x18(%rsp), %rbp
  4bfe91:      	movq	0x40(%rsp), %r10
  4bfe96:      	je	0x4bfeff <vize_l4::lang::tsrx::component::collect+0x1bf>
  4bfe98:      	movq	0x30(%rsp), %rdx
  4bfe9d:      	testq	%rdx, %rdx
  4bfea0:      	je	0x4bff42 <vize_l4::lang::tsrx::component::collect+0x202>
  4bfea6:      	leaq	(%rax,%rax,8), %rax
  4bfeaa:      	shlq	$0x5, %rax
  4bfeae:      	addq	%r10, %rax
  4bfeb1:      	movq	0x28(%rsp), %rcx
  4bfeb6:      	imulq	$0x78, %rdx, %rsi
  4bfeba:      	movl	0x110(%r10), %edx
  4bfec1:      	movl	0x114(%r10), %edi
  4bfec8:      	addq	$0x120, %r10            # imm = 0x120
  4bfecf:      	xorl	%r8d, %r8d
  4bfed2:      	jmp	0x4bfee9 <vize_l4::lang::tsrx::component::collect+0x1a9>
  4bfed4:      	nopw	%cs:(%rax,%rax)
  4bfee0:      	addq	$0x78, %r8
  4bfee4:      	cmpq	%r8, %rsi
  4bfee7:      	je	0x4bff50 <vize_l4::lang::tsrx::component::collect+0x210>
  4bfee9:      	movq	0x48(%rcx,%r8), %r9
  4bfeee:      	cmpl	%edx, 0x10(%r9)
  4bfef2:      	jne	0x4bfee0 <vize_l4::lang::tsrx::component::collect+0x1a0>
  4bfef4:      	cmpl	%edi, 0x14(%r9)
  4bfef8:      	jne	0x4bfee0 <vize_l4::lang::tsrx::component::collect+0x1a0>
  4bfefa:      	cmpq	%rax, %r10
  4bfefd:      	jne	0x4bfeba <vize_l4::lang::tsrx::component::collect+0x17a>
  4bfeff:      	movq	0x30(%rsp), %rax
  4bff04:      	movq	%rax, 0x10(%rbp)
  4bff08:      	movups	0x20(%rsp), %xmm0
  4bff0d:      	movups	%xmm0, (%rbp)
  4bff11:      	jmp	0x4bffe6 <vize_l4::lang::tsrx::component::collect+0x2a6>
  4bff16:      	movl	0x14(%rsp), %eax
  4bff1a:      	movq	0x18(%rsp), %rbp
  4bff1f:      	movl	%eax, 0x10(%rbp)
  4bff22:      	movq	0xc(%rsp), %rax
  4bff27:      	movq	%rax, 0x8(%rbp)
  4bff2b:      	movq	$-0x1, (%rbp)
  4bff33:      	movq	0x30(%rsp), %rbx
  4bff38:      	testq	%rbx, %rbx
  4bff3b:      	jne	0x4bff6c <vize_l4::lang::tsrx::component::collect+0x22c>
  4bff3d:      	jmp	0x4bffd3 <vize_l4::lang::tsrx::component::collect+0x293>
  4bff42:      	movl	0x110(%r10), %edx
  4bff49:      	movl	0x114(%r10), %edi
  4bff50:      	movb	$0x2, 0x8(%rbp)
  4bff54:      	movl	%edx, 0xc(%rbp)
  4bff57:      	movl	%edi, 0x10(%rbp)
  4bff5a:      	movq	$-0x1, (%rbp)
  4bff62:      	movq	0x30(%rsp), %rbx
  4bff67:      	testq	%rbx, %rbx
  4bff6a:      	je	0x4bffd3 <vize_l4::lang::tsrx::component::collect+0x293>
  4bff6c:      	movq	0x28(%rsp), %r14
  4bff71:      	movabsq	$-0x8000000000000000, %r15 # imm = 0x8000000000000000
  4bff7b:      	movl	$0x1, %r12d
  4bff81:      	movq	0x44420(%rip), %r13     # 0x5043a8 <writev+0x5043a8>
  4bff88:      	jmp	0x4bffac <vize_l4::lang::tsrx::component::collect+0x26c>
  4bff8a:      	nopw	(%rax,%rax)
  4bff90:      	movl	$0x10, %ecx
  4bff95:      	cmpq	$0x0, 0x8(%r14)
  4bff9a:      	je	0x4bffa3 <vize_l4::lang::tsrx::component::collect+0x263>
  4bff9c:      	movq	(%r14,%rcx), %rdi
  4bffa0:      	callq	*%r13
  4bffa3:      	addq	$0x78, %r14
  4bffa7:      	decq	%rbx
  4bffaa:      	je	0x4bffd3 <vize_l4::lang::tsrx::component::collect+0x293>
  4bffac:      	movq	(%r14), %rax
  4bffaf:      	movq	%rax, %rcx
  4bffb2:      	xorq	%r15, %rcx
  4bffb5:      	testq	%rax, %rax
  4bffb8:      	cmovnsq	%r12, %rcx
  4bffbc:      	testq	%rcx, %rcx
  4bffbf:      	je	0x4bffa3 <vize_l4::lang::tsrx::component::collect+0x263>
  4bffc1:      	cmpq	$0x1, %rcx
  4bffc5:      	jne	0x4bff90 <vize_l4::lang::tsrx::component::collect+0x250>
  4bffc7:      	movl	$0x8, %ecx
  4bffcc:      	testq	%rax, %rax
  4bffcf:      	jne	0x4bff9c <vize_l4::lang::tsrx::component::collect+0x25c>
  4bffd1:      	jmp	0x4bffa3 <vize_l4::lang::tsrx::component::collect+0x263>
  4bffd3:      	cmpq	$0x0, 0x20(%rsp)
  4bffd9:      	je	0x4bffe6 <vize_l4::lang::tsrx::component::collect+0x2a6>
  4bffdb:      	movq	0x28(%rsp), %rdi
  4bffe0:      	callq	*0x443c2(%rip)          # 0x5043a8 <writev+0x5043a8>
  4bffe6:      	movq	%rbp, %rax
  4bffe9:      	addq	$0x48, %rsp
  4bffed:      	popq	%rbx
  4bffee:      	popq	%r12
  4bfff0:      	popq	%r13
  4bfff2:      	popq	%r14
  4bfff4:      	popq	%r15
  4bfff6:      	popq	%rbp
  4bfff7:      	retq
  4bfff8:      	movq	%rax, %rbx
  4bfffb:      	leaq	0x20(%rsp), %rdi
  4c0000:      	callq	0x4bbd70 <core::ptr::drop_glue::<alloc::vec::Vec<vize_l4::lang::tsrx::component::Component>>>
  4c0005:      	movq	%rbx, %rdi
  4c0008:      	callq	0x4dee70 <_Unwind_Resume@plt>
